/**
 * Copies frontend vendor assets from node_modules into public/vendor/
 * so we never expose the entire node_modules directory to the browser.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const VENDOR_DIR = path.join(ROOT, 'public', 'vendor');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFirstExisting(candidates, destRelative) {
  const dest = path.join(VENDOR_DIR, destRelative);
  ensureDir(path.dirname(dest));

  for (const rel of candidates) {
    const src = path.join(ROOT, 'node_modules', rel);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dest);
      console.log(`[copy-vendor] ${rel} -> public/vendor/${destRelative}`);
      return true;
    }
  }

  console.warn(`[copy-vendor] WARNING: Could not find asset for ${destRelative} (tried: ${candidates.join(', ')})`);
  return false;
}

ensureDir(VENDOR_DIR);

// Preline UI browser bundle
copyFirstExisting(
  ['preline/dist/preline.js', 'preline/dist/index.js'],
  'preline/preline.js'
);

// Lucide icons UMD bundle
copyFirstExisting(
  ['lucide/dist/umd/lucide.min.js', 'lucide/dist/umd/lucide.js'],
  'lucide/lucide.min.js'
);

// SweetAlert2 JS & CSS
copyFirstExisting(
  ['sweetalert2/dist/sweetalert2.min.js', 'sweetalert2/dist/sweetalert2.all.min.js'],
  'sweetalert2/sweetalert2.min.js'
);
copyFirstExisting(
  ['sweetalert2/dist/sweetalert2.min.css'],
  'sweetalert2/sweetalert2.min.css'
);
