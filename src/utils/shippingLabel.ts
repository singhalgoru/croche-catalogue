export function downloadShippingPdf(labelPdf: string,awb: string): void {
  const bytes = Uint8Array.from(atob(labelPdf),character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],{ type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${awb}-label.pdf`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url),0);
}
