// Načíta knižnicu pdf.js z priečinka appky (docs/vendor/pdfjs) – až pri prvom importe,
// aby sa appka spúšťala rýchlo. Nič sa nesťahuje z internetu.

let loading = null;

export function loadPdfjs() {
  if (!loading) {
    loading = import('../../vendor/pdfjs/pdf.min.mjs')
      .then((pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
        return pdfjs;
      })
      .catch((err) => {
        loading = null;
        throw err;
      });
  }
  return loading;
}
