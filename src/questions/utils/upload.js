const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');

const UPLOADS_ROOT = path.resolve(__dirname, '..', '..', '..', 'uploads', 'questions');

const ALLOWED_IMAGE_MIME = Object.freeze({
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
});

function getMonthFolder() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

const imageStorage = multer.diskStorage({
  destination(req, file, cb) {
    const orgId = req.user && req.user._id ? String(req.user._id) : 'org';
    const month = getMonthFolder();
    const targetDir = path.join(UPLOADS_ROOT, orgId, month);
    fs.mkdirSync(targetDir, { recursive: true });
    req._uploadMonth = month;
    req._uploadOrgId = orgId;
    cb(null, targetDir);
  },
  filename(req, file, cb) {
    const ext = ALLOWED_IMAGE_MIME[file.mimetype] || '.png';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const uploadQuestionImage = multer({
  storage: imageStorage,
  limits: {
    fileSize: env.questions.maxUploadBytes,
    files: 1,
  },
  fileFilter(req, file, cb) {
    if (!ALLOWED_IMAGE_MIME[file.mimetype]) {
      return cb(new ApiError(400, 'Only PNG, JPEG, WEBP, and GIF images are allowed.', { code: 'INVALID_IMAGE_TYPE' }));
    }
    return cb(null, true);
  },
}).single('file');

const uploadImportFile = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max for CSV/JSON
    files: 1,
  },
  fileFilter(req, file, cb) {
    const name = String(file.originalname || '').toLowerCase();
    const okExt = name.endsWith('.csv') || name.endsWith('.json');
    const okMime = [
      'text/csv',
      'application/csv',
      'application/vnd.ms-excel',
      'application/json',
      'text/plain',
      'application/octet-stream',
    ].includes(file.mimetype);
    if (!okExt && !okMime) {
      return cb(new ApiError(400, 'Please upload a valid .csv or .json file.', { code: 'INVALID_IMPORT_FILE' }));
    }
    return cb(null, true);
  },
}).single('file');

module.exports = {
  UPLOADS_ROOT,
  uploadQuestionImage,
  uploadImportFile,
};
