import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine, ArrowRight, BriefcaseBusiness, Check, ChevronDown, CircleHelp,
  CloudUpload, FileText, FolderOpen, Layers3, LogOut, Menu, Plus, Search, ShieldCheck,
  Sparkles, Trash2, Upload, X,
} from 'lucide-react';

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'include',
      ...options,
      headers: options.body instanceof FormData
        ? options.headers
        : { 'Content-Type': 'application/json', ...options.headers },
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Can’t reach the ResumeShelf API. Start the server and check its configuration, then try again.');
    }
    throw error;
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message || 'Something went wrong. Please try again.');
  return data;
}

function formatDate(value) {
  if (!value) return 'Just now';
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value));
}

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'Y';
}

function AuthScreen({ onAuthenticated, bootError }) {
  const [registering, setRegistering] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await api(`/auth/${registering ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      onAuthenticated(user);
    } catch (issue) {
      setError(issue.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-brand"><span className="brand-mark"><Layers3 size={19} /></span> ResumeShelf</div>
      <section className="auth-card">
        <div className="eyebrow"><Sparkles size={14} /> A little more organized</div>
        <h1>{registering ? 'Make room for what’s next.' : 'Your next move, neatly filed.'}</h1>
        <p className="auth-copy">Keep every version of your resume close, considered, and ready when opportunity calls.</p>
        {bootError && <p className="form-error boot-error" role="alert">{bootError}</p>}
        <form onSubmit={submit} className="auth-form">
          {registering && <label>Your name<input autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Jamie Parker" /></label>}
          <label>Email address<input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" /></label>
          <label>Password<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength="8" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 8 characters" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" disabled={busy}>{busy ? 'One moment…' : registering ? 'Create your account' : 'Sign in'} <ArrowRight size={17} /></button>
        </form>
        <p className="auth-switch">{registering ? 'Already have a shelf?' : 'New around here?'} <button onClick={() => { setRegistering(!registering); setError(''); }}> {registering ? 'Sign in' : 'Create an account'}</button></p>
      </section>
      <p className="auth-footnote"><ShieldCheck size={15} /> Your documents are private and only visible to you.</p>
    </main>
  );
}

function ResumeCard({ resume, onAddVersion, onDelete, onDownload }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const file = resume.versions?.[0];
  const extension = file?.filename?.split('.').pop()?.toUpperCase() || 'FILE';
  return (
    <article className="resume-card">
      <div className={`file-tile ${extension === 'PDF' ? 'pdf' : 'doc'}`}><FileText size={22} /><span>{extension}</span></div>
      <div className="card-main">
        <div className="card-heading"><h3>{resume.title}</h3><button className="version-pill version-toggle" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}><Layers3 size={12} /> v{resume.versions?.length || 1}</button></div>
        <p className="role-line"><BriefcaseBusiness size={14} /> {resume.role || 'General resume'}{resume.company ? <><span className="dot">·</span>{resume.company}</> : null}</p>
        <div className="card-meta"><span>{file?.filename || 'Resume file'}</span><span className="dot">·</span><span>{formatDate(file?.uploadedAt || resume.updatedAt)}</span></div>
      </div>
      <div className="card-actions">
        <button className="icon-button" title="Download latest version" onClick={() => onDownload(resume._id, file?._id)}><ArrowDownToLine size={17} /></button>
        <div className="menu-wrap">
          <button className="icon-button" aria-label="Resume actions" onClick={() => setMenuOpen(!menuOpen)}><ChevronDown size={16} /></button>
          {menuOpen && <div className="card-menu">
            <button onClick={() => { setMenuOpen(false); onAddVersion(resume); }}><Upload size={15} /> Add a new version</button>
            <button className="danger-action" onClick={() => { setMenuOpen(false); onDelete(resume); }}><Trash2 size={15} /> Delete resume</button>
          </div>}
        </div>
      </div>
      {historyOpen && <div className="version-history">{resume.versions?.map((version, index) => <div className="history-row" key={version._id}><span className="history-version">v{resume.versions.length - index}</span><span className="history-filename">{version.filename}</span><span className="history-date">{formatDate(version.uploadedAt)}</span><button className="icon-button" title={`Download version ${resume.versions.length - index}`} onClick={() => onDownload(resume._id, version._id)}><ArrowDownToLine size={15} /></button></div>)}</div>}
    </article>
  );
}

function UploadDialog({ resume, onClose, onUploaded }) {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState(resume?.title || '');
  const [role, setRole] = useState(resume?.role || '');
  const [company, setCompany] = useState(resume?.company || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const isVersion = Boolean(resume);

  async function submit(event) {
    event.preventDefault();
    if (!file) return setError('Choose a PDF, DOC, or DOCX file to continue.');
    const body = new FormData();
    body.append('file', file);
    if (!isVersion) {
      body.append('title', title);
      body.append('role', role);
      body.append('company', company);
    }
    setBusy(true);
    setError('');
    try {
      await api(isVersion ? `/resumes/${resume._id}/versions` : '/resumes', { method: 'POST', body });
      onUploaded();
    } catch (issue) {
      setError(issue.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="upload-title">
        <div className="modal-top"><div><div className="eyebrow"><CloudUpload size={14} /> YOUR CAREER, IN GOOD ORDER</div><h2 id="upload-title">{isVersion ? 'Add a fresh version' : 'Add to your shelf'}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div>
        <p className="modal-copy">{isVersion ? `Upload a newer file for “${resume.title}”. Your earlier versions will stay right here.` : 'A role-specific resume is easier to find when it has a name.'}</p>
        <form onSubmit={submit}>
          {!isVersion && <div className="form-grid">
            <label>Give it a name<input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Product Designer — Spring" /></label>
            <label>Role <span className="optional">Optional</span><input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Product Designer" /></label>
            <label>Company <span className="optional">Optional</span><input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company name" /></label>
          </div>}
          <input ref={inputRef} className="visually-hidden" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { setFile(e.target.files?.[0] || null); setError(''); }} />
          <button type="button" className={`drop-zone ${file ? 'has-file' : ''}`} onClick={() => inputRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const dropped = e.dataTransfer.files?.[0]; if (dropped) setFile(dropped); }}>
            <span className="upload-icon">{file ? <Check size={20} /> : <Upload size={20} />}</span>
            <strong>{file ? file.name : 'Drop your resume here'}</strong>
            <span>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · Ready to upload` : 'or click to browse · PDF, DOC, DOCX · up to 10 MB'}</span>
          </button>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? 'Uploading…' : isVersion ? 'Save new version' : 'Save to shelf'} <ArrowRight size={16} /></button></div>
        </form>
      </section>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState('');
  const [resumes, setResumes] = useState([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All resumes');
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

  const loadResumes = useCallback(async () => {
    setLoading(true);
    try {
      setResumes(await api('/resumes'));
    } catch (issue) {
      if (issue.message) setNotice(issue.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    api('/auth/me').then(setUser).catch((issue) => {
      setUser(null);
      if (!/sign in|session has expired/i.test(issue.message)) setBootError(issue.message);
    }).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (user) loadResumes();
  }, [user, loadResumes]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const visibleResumes = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return resumes.filter((resume) => {
      const searchable = `${resume.title} ${resume.role || ''} ${resume.company || ''} ${resume.versions?.[0]?.filename || ''}`.toLowerCase();
      const matchesQuery = !normalized || searchable.includes(normalized);
      const matchesFilter = filter === 'All resumes' || (resume.versions?.[0]?.filename || '').toLowerCase().endsWith(filter.toLowerCase());
      return matchesQuery && matchesFilter;
    });
  }, [filter, query, resumes]);

  async function download(resumeId, versionId) {
    try {
      const response = await fetch(`/api/resumes/${resumeId}/versions/${versionId}/download`, { credentials: 'include' });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.message || 'Could not download that file.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const disposition = response.headers.get('Content-Disposition') || '';
      const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
      link.download = encodedName ? decodeURIComponent(encodedName) : 'resume';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (issue) {
      setNotice(issue.message);
    }
  }

  async function deleteResume(resume) {
    if (!window.confirm(`Delete “${resume.title}” and all of its versions? This cannot be undone.`)) return;
    try {
      await api(`/resumes/${resume._id}`, { method: 'DELETE' });
      setResumes((current) => current.filter((item) => item._id !== resume._id));
      setNotice('Resume and its versions deleted.');
    } catch (issue) {
      setNotice(issue.message);
    }
  }

  async function signOut() {
    try {
      await api('/auth/logout', { method: 'POST' });
      setUser(null);
      setResumes([]);
    } catch (issue) {
      setNotice(issue.message);
    }
  }

  if (!ready) return <div className="loading-screen"><span className="brand-mark"><Layers3 size={19} /></span><span>Getting your shelf ready…</span></div>;
  if (!user) return <AuthScreen onAuthenticated={setUser} bootError={bootError} />;

  const versionCount = resumes.reduce((total, resume) => total + (resume.versions?.length || 0), 0);
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand"><span className="brand-mark"><Layers3 size={19} /></span><span>ResumeShelf</span></div>
        <div className="workspace-label">WORKSPACE</div>
        <button className="nav-item active"><FolderOpen size={17} /> My resumes <span className="nav-count">{resumes.length}</span></button>
        <div className="sidebar-bottom">
          <div className="privacy-card"><span className="privacy-icon"><ShieldCheck size={17} /></span><strong>Just yours.</strong><p>Your resumes are private and stored securely.</p></div>
          <div className="profile-row"><div className="avatar">{initials(user.name)}</div><div className="profile-details"><strong>{user.name}</strong><span>Personal workspace</span></div><button className="icon-button signout-button" onClick={signOut} title="Sign out"><LogOut size={17} /></button></div>
        </div>
      </aside>
      {mobileNav && <button className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
      <main className="main-area">
        <header className="topbar"><button className="mobile-menu icon-button" onClick={() => setMobileNav(!mobileNav)} aria-label="Toggle navigation"><Menu size={19} /></button><div className="breadcrumb">Workspace <span>/</span> <strong>My resumes</strong></div><button className="help-button" onClick={() => setNotice('PDF, DOC, or DOCX files up to 10 MB are welcome.')}><CircleHelp size={17} /> <span>Help</span></button></header>
        <div className="content">
          <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-dot" /> YOUR CAREER, IN GOOD ORDER</div><h1>A shelf of possibilities.</h1><p className="welcome-copy">Every version, every opportunity — all in one thoughtful place.</p></div><button className="button button-primary add-button" onClick={() => setDialog({})}><Plus size={18} /> Add a resume</button></section>
          <section className="stats-row" aria-label="Resume library summary">
            <div className="stat-card"><span className="stat-icon amber"><FileText size={17} /></span><div><span className="stat-label">On your shelf</span><strong>{resumes.length.toString().padStart(2, '0')} <small>resumes</small></strong></div></div>
            <div className="stat-card"><span className="stat-icon lilac"><Layers3 size={17} /></span><div><span className="stat-label">Saved along the way</span><strong>{versionCount.toString().padStart(2, '0')} <small>versions</small></strong></div></div>
            <div className="stat-note"><Sparkles size={16} /><span>A good fit starts with a resume that feels like <em>you.</em></span></div>
          </section>
          <section className="library-section">
            <div className="section-heading"><div><h2>Your resumes <span className="heading-count">{resumes.length}</span></h2><p>A little organization goes a long way.</p></div><button className="text-button" onClick={() => { setQuery(''); setFilter('All resumes'); }}>Clear filters <ArrowRight size={14} /></button></div>
            <div className="toolbar"><div className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by title, role, or company…" aria-label="Search resumes" />{query && <button onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button>}</div><div className="filter-group" aria-label="Filter by file type">{['All resumes', 'PDF', 'DOCX'].map((option) => <button key={option} className={filter === option ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter(option)}>{option}</button>)}</div></div>
            <div className="resume-list">
              {loading ? <div className="empty-state"><span className="empty-icon"><Layers3 size={22} /></span><h3>Gathering your resumes…</h3><p>This should only take a moment.</p></div>
                : visibleResumes.length ? visibleResumes.map((resume) => <ResumeCard key={resume._id} resume={resume} onAddVersion={(item) => setDialog(item)} onDelete={deleteResume} onDownload={download} />)
                  : resumes.length ? <div className="empty-state"><span className="empty-icon"><Search size={22} /></span><h3>No matches this time.</h3><p>Try a different search or clear the filters.</p><button className="button button-quiet" onClick={() => { setQuery(''); setFilter('All resumes'); }}>Clear search</button></div>
                    : <div className="empty-state first-empty"><span className="empty-icon"><BriefcaseBusiness size={22} /></span><h3>Your next chapter starts here.</h3><p>Add your first resume and give every opportunity a version of you that feels just right.</p><button className="button button-primary" onClick={() => setDialog({})}><Plus size={17} /> Add your first resume</button></div>}
            </div>
            <div className="storage-note"><ShieldCheck size={14} /> Your documents stay private. Always.</div>
          </section>
          <footer className="page-footer"><span>Made for wherever your work takes you.</span><span><Check size={13} /> All caught up</span></footer>
        </div>
      </main>
      {dialog && <UploadDialog resume={dialog._id ? dialog : null} onClose={() => setDialog(null)} onUploaded={() => { setDialog(null); loadResumes(); setNotice('Your resume is safely on the shelf.'); }} />}
      {notice && <div className="toast" role="status"><Check size={16} /> {notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
    </div>
  );
}
