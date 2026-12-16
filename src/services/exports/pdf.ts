export interface PdfTable { title: string; subtitle?: string; headers: string[]; rows: (string | number)[][] }

/** Construit le PDF (A4, paysage au-delà de 6 colonnes). Séparé du téléchargement pour être testable. */
export async function buildPdf(opts: PdfTable) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: opts.headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  doc.setFontSize(16);
  doc.text(opts.title, 40, 48);
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(opts.subtitle ?? `Exporté le ${new Date().toLocaleDateString('fr-CI')} — Soldeo`, 40, 66);
  autoTable(doc, {
    startY: 84,
    head: [opts.headers],
    // jsPDF ne gère pas l'espace fine insécable des formats français.
    body: opts.rows.map((r) => r.map((c) => String(c).replace(/[\u202F\u00A0]/g, ' '))),
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [14, 94, 79] },
  });
  return doc;
}

/** Export PDF, chargé à la demande pour ne pas alourdir le premier affichage. */
export async function downloadPdf(opts: PdfTable & { filename: string }): Promise<void> {
  (await buildPdf(opts)).save(opts.filename);
}
