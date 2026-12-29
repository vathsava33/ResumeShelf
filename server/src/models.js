import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
}, { timestamps: true });

const versionSchema = new mongoose.Schema({
  filename: { type: String, required: true },
  key: { type: String, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
}, { timestamps: { createdAt: 'uploadedAt', updatedAt: false } });

const resumeSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 100 },
  role: { type: String, trim: true, maxlength: 100, default: '' },
  company: { type: String, trim: true, maxlength: 100, default: '' },
  versions: { type: [versionSchema], validate: [(versions) => versions.length > 0, 'A resume must have at least one version.'] },
}, { timestamps: true });

resumeSchema.index({ owner: 1, updatedAt: -1 });

export const User = mongoose.model('User', userSchema);
export const Resume = mongoose.model('Resume', resumeSchema);
