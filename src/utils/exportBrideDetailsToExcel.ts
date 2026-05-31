import ExcelJS from 'exceljs';

export interface BrideDetailsRow {
  brideName: string;
  phoneNumber: string;
  instagramId: string;
  venue: string;
  city: string;
  organizations: string;
  eventDate: string;
  status: string;
  dealValue: number;
}

export const exportBrideDetailsToExcel = async (
  rows: BrideDetailsRow[],
  filename: string = `bride_details_${new Date().toISOString().split('T')[0]}.xlsx`,
) => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Bride Details');

  worksheet.columns = [
    { header: 'Bride Name', key: 'brideName', width: 30 },
    { header: 'Phone Number', key: 'phoneNumber', width: 18 },
    { header: 'Instagram ID', key: 'instagramId', width: 22 },
    { header: 'Venue', key: 'venue', width: 25 },
    { header: 'City', key: 'city', width: 18 },
    { header: 'Organizations', key: 'organizations', width: 40 },
    { header: 'Event Date', key: 'eventDate', width: 18 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Deal Value (₹)', key: 'dealValue', width: 18 },
  ];

  // Style header row
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  rows.forEach((row) => {
    worksheet.addRow({
      brideName: row.brideName || '-',
      phoneNumber: row.phoneNumber || '-',
      instagramId: row.instagramId || '-',
      venue: row.venue || '-',
      city: row.city || '-',
      organizations: row.organizations || '-',
      eventDate: row.eventDate || '-',
      status: row.status || '-',
      dealValue: row.dealValue || 0,
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.URL.revokeObjectURL(url);
};


