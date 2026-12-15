import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { StudentSlipResponse } from '../types';

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Gagal memuat logo'));
      img.src = src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 160;
    canvas.height = img.naturalHeight || 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function fitTextOrWrap(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  baseSize: number,
  minSize: number
): { lines: string[]; fontSize: number } {
  doc.setFontSize(baseSize);
  if (doc.getTextWidth(text) <= maxWidth) {
    return { lines: [text], fontSize: baseSize };
  }
  doc.setFontSize(minSize);
  if (doc.getTextWidth(text) <= maxWidth) {
    return { lines: [text], fontSize: minSize };
  }
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  return { lines, fontSize: minSize };
}

export function renderSlipOntoPdf(
  doc: jsPDF,
  slip: StudentSlipResponse,
  logoDataUrl: string | null
): void {
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm (A4)
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm (A4)
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2; // 186mm
  const footerLineY = pageHeight - 21; // 276mm
  const maxBodyY = footerLineY - 3; // 273mm

  let cursorY = 9.5;

  // 1. Logo & Tajuk Rasmi Sekolah (Padat & Seimbang)
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', (pageWidth - 14) / 2, cursorY, 14, 14);
    cursorY += 17;
  } else {
    cursorY += 3;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(29, 78, 216);
  doc.text('PORTAL RASMI IBU BAPA & PENJAGA', pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 4.5;

  doc.setFontSize(12);
  doc.setTextColor(15, 41, 87);
  doc.text(slip.tetapanSekolah.namaSekolah, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(slip.tetapanSekolah.alamatSekolah, pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 3.2;

  doc.setDrawColor(15, 41, 87);
  doc.setLineWidth(0.5);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  cursorY += 5.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('SLIP KEPUTUSAN PEPERIKSAAN / UJIAN MURID', pageWidth / 2, cursorY, { align: 'center' });
  cursorY += 4;

  // 2. Bahagian A: Maklumat Murid (Susun Atur Anti-Tindih dengan Kelebaran Terkawal)
  const m = slip.maklumatMurid;
  const boxX = marginX;
  const boxY = cursorY;
  const leftLabelX = boxX + 4;
  const leftValX = boxX + 35;
  const leftValMaxW = 59; // Berakhir pada x = 106mm
  const rightLabelX = boxX + 98; // Bermula pada x = 110mm (jurang 4mm selamat)
  const rightValX = boxX + 133; // Bermula pada x = 145mm
  const rightValMaxW = pageWidth - marginX - 4 - rightValX; // ~49mm

  const absentText =
    m.jumlahHariTidakHadir !== undefined && m.jumlahHariTidakHadir !== ''
      ? /^\d+$/.test(m.jumlahHariTidakHadir.trim())
        ? `${m.jumlahHariTidakHadir.trim()} hari`
        : m.jumlahHariTidakHadir
      : '-';

  // Pra-ukur baris Bahagian A supaya ketinggian kotak sentiasa tepat
  doc.setFont('helvetica', 'normal');
  const namaFit = fitTextOrWrap(doc, m.nama || '-', contentWidth - 40, 8.2, 7.3);

  interface PairRow {
    leftLabel: string;
    leftFit: { lines: string[]; fontSize: number };
    rightLabel: string;
    rightFit: { lines: string[]; fontSize: number };
  }

  const pairRows: PairRow[] = [
    {
      leftLabel: 'No. Kad Pengenalan:',
      leftFit: fitTextOrWrap(doc, m.noIcBertopeng || '-', leftValMaxW, 8, 7.2),
      rightLabel: 'Peperiksaan:',
      rightFit: fitTextOrWrap(
        doc,
        m.kodPeperiksaan
          ? `${m.kodPeperiksaan}${m.tahunPeperiksaan ? ` (${m.tahunPeperiksaan})` : ''}`
          : '-',
        rightValMaxW,
        8,
        6.8
      ),
    },
    {
      leftLabel: 'Tingkatan / Kelas:',
      leftFit: fitTextOrWrap(doc, `${m.tingkatan} · ${m.kelas}`, leftValMaxW, 8, 7.2),
      rightLabel: 'Kelas Tahun Depan:',
      rightFit: fitTextOrWrap(doc, m.kelasTahunDepan || '-', rightValMaxW, 8, 7.2),
    },
    {
      leftLabel: 'E-mel DELIMa:',
      leftFit: fitTextOrWrap(doc, m.emelDelima || '-', leftValMaxW, 8, 6.8),
      rightLabel: 'Kedudukan Kelas:',
      rightFit: fitTextOrWrap(doc, m.kedudukanKelas || '-', rightValMaxW, 8, 7.2),
    },
    {
      leftLabel: 'Guru Kelas:',
      leftFit: fitTextOrWrap(doc, m.guruKelas || '-', leftValMaxW, 8, 7.0),
      rightLabel: 'Kedudukan Tingkatan:',
      rightFit: fitTextOrWrap(doc, m.kedudukanTingkatan || '-', rightValMaxW, 8, 7.2),
    },
    {
      leftLabel: 'Rekod Kehadiran:',
      leftFit: fitTextOrWrap(doc, m.kehadiran || '-', leftValMaxW, 8, 7.0),
      rightLabel: 'Hari Tidak Hadir:',
      rightFit: fitTextOrWrap(doc, absentText, rightValMaxW, 8, 7.2),
    },
  ];

  const lineStep = 3.5;
  const rowGap = 1.2;
  const namaBlockH = namaFit.lines.length * lineStep + rowGap;
  const pairHeights = pairRows.map(
    (row) => Math.max(row.leftFit.lines.length, row.rightFit.lines.length) * lineStep + rowGap
  );
  const infoBoxHeight = 8.5 + namaBlockH + pairHeights.reduce((a, b) => a + b, 0) + 1.5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(boxX, boxY, contentWidth, infoBoxHeight, 1.8, 1.8, 'FD');

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 41, 87);
  doc.text('BAHAGIAN A: MAKLUMAT MURID', leftLabelX, boxY + 5.2);

  let rowY = boxY + 9.8;

  // Baris penuh Nama Murid
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Nama Murid:', leftLabelX, rowY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(namaFit.fontSize);
  doc.text(namaFit.lines, leftValX, rowY, { lineHeightFactor: 1.15 });
  rowY += namaBlockH;

  // Baris dua lajur
  pairRows.forEach((row, idx) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text(row.leftLabel, leftLabelX, rowY);
    doc.text(row.rightLabel, rightLabelX, rowY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(row.leftFit.fontSize);
    doc.text(row.leftFit.lines, leftValX, rowY, { lineHeightFactor: 1.15 });

    doc.setFontSize(row.rightFit.fontSize);
    doc.text(row.rightFit.lines, rightValX, rowY, { lineHeightFactor: 1.15 });

    rowY += pairHeights[idx];
  });

  cursorY = boxY + infoBoxHeight + 5;

  // 3. Pra-ukur Bahagian C & Ulasan supaya keseluruhan slip muat 1 muka surat A4
  const r = slip.rumusan;
  const sumTextFontSize = slip.keputusan.length >= 14 ? 7.4 : 8;
  const sumLineStep = slip.keputusan.length >= 14 ? 3.5 : 3.9;
  const innerW = contentWidth - 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(sumTextFontSize);
  const statsLine = `Jumlah Mata Pelajaran: ${r.jumlahSubjek}   |   Bilangan Lulus: ${r.bilanganLulus}   |   Bilangan Gagal: ${r.bilanganGagal}   |   Purata Markah: ${r.purataMarkah}%`;
  const statsLines = doc.splitTextToSize(statsLine, innerW) as string[];
  const pecahanLines = doc.splitTextToSize(
    `Gred Purata: ${r.gredPurata}   |   Pecahan Gred: ${r.ringkasanGred}`,
    innerW
  ) as string[];
  const summaryLines = doc.splitTextToSize(r.ringkasanPencapaian || '-', innerW - 37) as string[];

  const rumusanBoxHeight =
    7.5 +
    statsLines.length * sumLineStep +
    pecahanLines.length * sumLineStep +
    summaryLines.length * sumLineStep +
    3.5;

  const ulasanLines = m.ulasanGuru
    ? (doc.splitTextToSize(m.ulasanGuru, contentWidth - 4) as string[])
    : [];
  const ulasanHeight = ulasanLines.length > 0 ? 5.5 + ulasanLines.length * sumLineStep + 2 : 0;
  const bottomReservedH = rumusanBoxHeight + (ulasanHeight > 0 ? 3.5 + ulasanHeight : 0) + 4;

  // 4. Bahagian B: Keputusan Peperiksaan (Jadual Terlaras 1 Muka Surat)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 41, 87);
  doc.text('BAHAGIAN B: KEPUTUSAN PEPERIKSAAN', marginX, cursorY);
  cursorY += 2.2;

  const subjectCount = slip.keputusan.length;
  const availableTableH = Math.max(45, maxBodyY - cursorY - bottomReservedH);
  const estRowBudget = availableTableH / Math.max(2, subjectCount + 1);

  let tableFontSize = 8.5;
  let cellPadV = 2.0;
  if (subjectCount >= 14 || estRowBudget < 5.8) {
    tableFontSize = 7.2;
    cellPadV = 1.1;
  } else if (subjectCount >= 11 || estRowBudget < 6.8) {
    tableFontSize = 7.8;
    cellPadV = 1.45;
  } else if (subjectCount >= 9) {
    tableFontSize = 8.2;
    cellPadV = 1.75;
  }

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, bottom: pageHeight - maxBodyY },
    head: [['Bil.', 'Mata Pelajaran', 'Markah', 'Gred', 'Status']],
    body: slip.keputusan.map((row) => [
      String(row.bil),
      row.mataPelajaran,
      String(row.markah),
      row.gred,
      row.markah === 'TH' ? 'Tidak Hadir' : row.lulus ? 'Lulus' : 'Gagal',
    ]),
    rowPageBreak: 'avoid',
    pageBreak: 'avoid',
    styles: {
      fontSize: tableFontSize,
      cellPadding: { top: cellPadV, right: 2.4, bottom: cellPadV, left: 2.4 },
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 41, 87],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: Math.min(8.5, tableFontSize + 0.3),
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { halign: 'left' },
      2: { halign: 'center', cellWidth: 22 },
      3: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
      4: { halign: 'center', cellWidth: 28 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const rawText = String(data.cell.raw || '');
        if (data.column.index === 4) {
          if (rawText === 'Lulus') {
            data.cell.styles.textColor = [4, 120, 87];
            data.cell.styles.fontStyle = 'bold';
          } else if (rawText === 'Gagal') {
            data.cell.styles.textColor = [190, 18, 60];
            data.cell.styles.fontStyle = 'bold';
          } else {
            data.cell.styles.textColor = [71, 85, 105];
          }
        } else if (data.column.index === 3 && (rawText === 'G' || rawText === 'F' || rawText === 'TH')) {
          data.cell.styles.textColor = [190, 18, 60];
        }
      }
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY + 50;
  let sumY = Math.min(finalY + 4.5, maxBodyY - (rumusanBoxHeight + (ulasanHeight > 0 ? 3.5 + ulasanHeight : 0)));
  if (sumY < finalY + 2) {
    sumY = finalY + 2;
  }

  // 5. Bahagian C: Rumusan Keputusan
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, sumY, contentWidth, rumusanBoxHeight, 1.8, 1.8, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 41, 87);
  doc.text('BAHAGIAN C: RUMUSAN KEPUTUSAN', marginX + 4, sumY + 5.2);

  let textY = sumY + 10;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(sumTextFontSize);
  doc.setTextColor(30, 41, 59);
  doc.text(statsLines, marginX + 4, textY, { lineHeightFactor: 1.15 });
  textY += statsLines.length * sumLineStep;

  doc.text(pecahanLines, marginX + 4, textY, { lineHeightFactor: 1.15 });
  textY += pecahanLines.length * sumLineStep + 0.5;

  doc.setFont('helvetica', 'bold');
  doc.text('Ringkasan Pencapaian:', marginX + 4, textY);
  doc.setFont('helvetica', 'normal');
  doc.text(summaryLines, marginX + 41, textY, { lineHeightFactor: 1.15 });

  let afterSumY = sumY + rumusanBoxHeight + 4;

  // 6. Ulasan Guru Kelas (jika ada) — dijamin tidak bertindih dengan footer
  if (ulasanLines.length > 0 && afterSumY + ulasanHeight <= maxBodyY + 1) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 41, 87);
    doc.text('Ulasan Guru Kelas:', marginX, afterSumY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(sumTextFontSize);
    doc.setTextColor(51, 65, 85);
    doc.text(ulasanLines, marginX, afterSumY + 4.2, { lineHeightFactor: 1.15 });
  }

  // 7. Footer Rasmi (Tetap di bahagian bawah muka surat)
  const dateLabel = new Date(slip.tarikhJana).toLocaleDateString('ms-MY', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, footerLineY, pageWidth - marginX, footerLineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dijana melalui Portal Rasmi ${slip.tetapanSekolah.namaSekolah} pada ${dateLabel}`,
    marginX,
    footerLineY + 5
  );
  doc.text(
    'Slip ini dijana oleh sistem komputer dan sah untuk rujukan rasmi ibu bapa / penjaga.',
    marginX,
    footerLineY + 9.5
  );
}

export async function generateResultSlipPdf(
  slip: StudentSlipResponse,
  options?: { autoPrint?: boolean }
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const logoDataUrl = await loadImageAsDataUrl(slip.tetapanSekolah.logoUrl);
  renderSlipOntoPdf(doc, slip, logoDataUrl);

  if (options?.autoPrint) {
    doc.autoPrint();
  }

  const m = slip.maklumatMurid;
  const safeSlug = m.nama
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 30);
  const fileName = `SLIP_KEPUTUSAN_${safeSlug}_${m.kodPeperiksaan.replace(/\s+/g, '_')}_${m.tahunPeperiksaan}.pdf`;
  doc.save(fileName);
}

export async function generateClassBulkSlipPdf(
  slips: StudentSlipResponse[],
  kelas: string,
  tahun: string,
  kodPeperiksaan: string
): Promise<void> {
  if (slips.length === 0) return;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const logoDataUrl = await loadImageAsDataUrl(slips[0].tetapanSekolah.logoUrl);

  for (let i = 0; i < slips.length; i++) {
    if (i > 0) {
      doc.addPage('a4', 'portrait');
    }
    renderSlipOntoPdf(doc, slips[i], logoDataUrl);
  }

  const safeClass = kelas
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const safeExam = kodPeperiksaan
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  doc.save(`SLIP_PUKAL_${safeClass}_${safeExam}_${tahun}.pdf`);
}
