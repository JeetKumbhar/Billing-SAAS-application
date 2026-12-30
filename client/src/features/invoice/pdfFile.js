// File name for a saved invoice PDF: customer name and bill date, e.g. Jeet-Kumbhar-2026-12-25.pdf
export function invoicePdfName(customerName, date) {
  const name = String(customerName || 'Walk-in customer')
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'Customer'
  const day = /^\d{4}-\d{2}-\d{2}/.test(date ?? '') ? date.slice(0, 10) : 'invoice'
  return `${name}-${day}.pdf`
}

// Renders the on-screen invoice to an A4 PDF and downloads it directly (no print window).
// The libraries load only when the button is used, so they do not slow the first page load.
export async function downloadInvoicePdf(element, fileName) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')])
  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    onclone: (doc) => {
      const clone = doc.querySelector('.invoice')
      if (!clone) return
      clone.style.width = '794px'
      clone.style.minWidth = '794px'
      clone.style.maxWidth = 'none'
      if (clone.parentElement) clone.parentElement.style.overflow = 'visible'
    },
  })
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  const margin = 8
  const pageW = pdf.internal.pageSize.getWidth() - margin * 2
  const pageH = pdf.internal.pageSize.getHeight() - margin * 2
  let imgW = pageW
  let imgH = (canvas.height * imgW) / canvas.width
  // A bill only slightly taller than one page is scaled down to fit one page.
  if (imgH > pageH && imgH <= pageH * 1.2) {
    imgH = pageH
    imgW = (canvas.width * imgH) / canvas.height
  }
  const x = margin + (pageW - imgW) / 2
  if (imgH <= pageH) {
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, margin, imgW, imgH)
  } else {
    // Longer bills continue on following pages, one page-height slice at a time.
    const slicePx = Math.floor((pageH * canvas.width) / pageW)
    for (let top = 0, page = 0; top < canvas.height; top += slicePx, page += 1) {
      const h = Math.min(slicePx, canvas.height - top)
      const part = document.createElement('canvas')
      part.width = canvas.width
      part.height = h
      part.getContext('2d').drawImage(canvas, 0, top, canvas.width, h, 0, 0, canvas.width, h)
      if (page > 0) pdf.addPage()
      pdf.addImage(part.toDataURL('image/png'), 'PNG', margin, margin, pageW, (h * pageW) / canvas.width)
    }
  }
  pdf.save(fileName)
}
