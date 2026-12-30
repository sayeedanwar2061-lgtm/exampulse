/**
 * Standalone Certificate Page: High-Resolution PNG Image Download
 */
(function () {
  'use strict';

  const printBtn = document.getElementById('cert-print-btn');
  const dataEl = document.getElementById('cert-standalone-data');
  if (!printBtn || !dataEl) return;

  printBtn.addEventListener('click', () => {
    try {
      const payload = JSON.parse(dataEl.textContent || '{}');
      if (payload.certificate && typeof window.epDownloadCertificatePng === 'function') {
        window.epDownloadCertificatePng(payload.certificate, payload.qrSvg || '');
        return;
      }
    } catch {
      // ignore
    }
    window.print();
  });
})();
