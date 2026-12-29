import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Resume, User } from './models.js';

const app = express();
const port = Number(process.env.PORT || 4000);
const jwtSecret = process.env.JWT_SECRET;
const bucket = process.env.AWS_S3_BUCKET;
const allowedTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) return callback(new Error('Choose a PDF, DOC, or DOCX file.'));
    callback(null, true);
  },
});
const s3 = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? { credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY } }
    : {}),
});

app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());

function issueToken(userId) {
  return jwt.sign({ sub: userId }, jwtSecret, { expiresIn: '7d' });
}

function setAuthCookie(res, userId) {
  res.cookie('resumeshelf_token', issueToken(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

async function requireAuth(req, res, next) {
  const token = req.cookies.resumeshelf_token;
  if (!token) return res.status(401).json({ message: 'Please sign in to continue.' });
  try {
    const payload = jwt.verify(token, jwtSecret);
    const user = await User.findById(payload.sub).select('_id name email');
    if (!user) return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    req.user = user;
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
    }
    return next(error);
  }
}

function safeUser(user) {
  return { id: user._id, name: user.name, email: user.email };
}

function presentResume(resume, newestFirst = false) {
  const record = typeof resume.toObject === 'function' ? resume.toObject() : resume;
  const versions = record.versions.map(({ key, ...version }) => version);
  return { ...record, versions: newestFirst ? versions.reverse() : versions };
}

function requireStorage(_req, _res, next) {
  if (!bucket) return next(new Error('File storage is not configured. Set AWS_S3_BUCKET and AWS_REGION.'));
  return next();
}

function safeFilename(filename) {
  return path.basename(filename).replace(/[^\w.\- ()]/g, '_').slice(0, 150) || 'resume';
}

async function storeFile(file, ownerId) {
  const key = `${ownerId}/${crypto.randomUUID()}-${safeFilename(file.originalname)}`;
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: file.buffer,
    ContentType: file.mimetype,
    ServerSideEncryption: 'AES256',
  }));
  return { filename: safeFilename(file.originalname), key, contentType: file.mimetype, size: file.size };
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many sign-in attempts. Please wait a little and try again.' },
});

app.post('/api/auth/register', authLimiter, async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (name.length < 1 || name.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 72) {
      return res.status(400).json({ message: 'Enter a name, a valid email, and a password between 8 and 72 characters.' });
    }
    const exists = await User.exists({ email });
    if (exists) return res.status(409).json({ message: 'An account with that email already exists.' });
    const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12) });
    setAuthCookie(res, user._id);
    return res.status(201).json(safeUser(user));
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ message: 'An account with that email already exists.' });
    return next(error);
  }
});

app.post('/api/auth/login', authLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'That email and password combination didn’t match.' });
    }
    setAuthCookie(res, user._id);
    return res.json(safeUser(user));
  } catch (error) {
    return next(error);
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => res.json(safeUser(req.user)));

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie('resumeshelf_token', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' });
  res.status(204).end();
});

app.get('/api/resumes', requireAuth, async (req, res, next) => {
  try {
    const resumes = await Resume.find({ owner: req.user._id }).sort({ updatedAt: -1 }).lean();
    return res.json(resumes.map((resume) => presentResume(resume, true)));
  } catch (error) {
    return next(error);
  }
});

app.post('/api/resumes', requireAuth, requireStorage, upload.single('file'), async (req, res, next) => {
  let stored;
  try {
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const role = typeof req.body.role === 'string' ? req.body.role.trim() : '';
    const company = typeof req.body.company === 'string' ? req.body.company.trim() : '';
    if (!req.file) return res.status(400).json({ message: 'Choose a resume file to upload.' });
    if (!title || title.length > 100 || role.length > 100 || company.length > 100) {
      return res.status(400).json({ message: 'Add a title (up to 100 characters); role and company can be up to 100 characters each.' });
    }
    stored = await storeFile(req.file, req.user._id);
    const resume = await Resume.create({ owner: req.user._id, title, role, company, versions: [stored] });
    return res.status(201).json(presentResume(resume));
  } catch (error) {
    if (stored) {
      try {
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: [{ Key: stored.key }] } }));
      } catch (cleanupError) {
        console.error('Could not clean up an unreferenced S3 upload:', cleanupError);
      }
    }
    return next(error);
  }
});

app.post('/api/resumes/:resumeId/versions', requireAuth, requireStorage, upload.single('file'), async (req, res, next) => {
  let stored;
  try {
    if (!req.file) return res.status(400).json({ message: 'Choose a resume file to upload.' });
    const resume = await Resume.findOne({ _id: req.params.resumeId, owner: req.user._id });
    if (!resume) return res.status(404).json({ message: 'Resume not found.' });
    stored = await storeFile(req.file, req.user._id);
    resume.versions.push(stored);
    await resume.save();
    return res.status(201).json(presentResume(resume));
  } catch (error) {
    if (stored) {
      try {
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: [{ Key: stored.key }] } }));
      } catch (cleanupError) {
        console.error('Could not clean up an unreferenced S3 upload:', cleanupError);
      }
    }
    return next(error);
  }
});

app.get('/api/resumes/:resumeId/versions/:versionId/download', requireAuth, requireStorage, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.resumeId, owner: req.user._id });
    if (!resume) return res.status(404).json({ message: 'Resume not found.' });
    const version = resume.versions.id(req.params.versionId);
    if (!version) return res.status(404).json({ message: 'Resume version not found.' });
    const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: version.key }));
    res.setHeader('Content-Type', version.contentType);
    res.setHeader('Content-Length', version.size);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(version.filename)}`);
    result.Body.on('error', next);
    return result.Body.pipe(res);
  } catch (error) {
    return next(error);
  }
});

app.delete('/api/resumes/:resumeId', requireAuth, requireStorage, async (req, res, next) => {
  try {
    const resume = await Resume.findOne({ _id: req.params.resumeId, owner: req.user._id });
    if (!resume) return res.status(404).json({ message: 'Resume not found.' });
    const objects = resume.versions.map((version) => ({ Key: version.key }));
    if (objects.length) {
      const result = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects, Quiet: false } }));
      if (result.Errors?.length) throw new Error('Some resume files could not be removed from storage. Please try again.');
    }
    await resume.deleteOne();
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'Files must be 10 MB or smaller.' : 'Choose one resume file at a time.';
    return res.status(400).json({ message });
  }
  if (error.message === 'Choose a PDF, DOC, or DOCX file.') return res.status(400).json({ message: error.message });
  if (error.name === 'CastError') return res.status(404).json({ message: 'Resume not found.' });
  if (error.name === 'ValidationError') return res.status(400).json({ message: 'Please check the resume details and try again.' });
  console.error(error);
  return res.status(500).json({ message: error.message || 'The server could not complete that request.' });
});

const clientDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientDirectory));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDirectory, 'index.html')));
}

if (!jwtSecret || jwtSecret.length < 32) {
  console.error('Set JWT_SECRET to a random value of at least 32 characters before starting the server.');
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error('Set MONGODB_URI before starting the server.');
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
app.listen(port, () => console.log(`ResumeShelf API listening on http://localhost:${port}`));
