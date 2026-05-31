import ExcelJS from 'exceljs';
import type { Person } from '../types/person';

export const exportPersonsToExcel = async (
  persons: Person[],
  filename: string = `persons_export_${new Date().toISOString().split('T')[0]}.xlsx`
) => {
  // Create a new workbook and worksheet
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Persons');

  // Define columns
  worksheet.columns = [
    { header: 'Person ID', key: 'personId', width: 10 },
    { header: 'Name', key: 'name', width: 30 },
    { header: 'Phone', key: 'phone', width: 15 },
    { header: 'Email', key: 'email', width: 25 },
    { header: 'Instagram ID', key: 'instagramId', width: 20 },
    { header: 'Organization', key: 'organization', width: 25 },
    { header: 'Owner', key: 'owner', width: 20 },
    { header: 'Label', key: 'label', width: 15 },
    { header: 'Source', key: 'source', width: 15 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Venue', key: 'venue', width: 20 },
    { header: 'Event Date', key: 'eventDate', width: 15 },
    { header: 'Lead Date', key: 'leadDate', width: 15 },
    { header: 'Created Date', key: 'createdDate', width: 20 },
    { header: 'Updated Date', key: 'updatedDate', width: 20 },
  ];

  // Style the header row - make all headers bold
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE5E7EB' }
  };

  // Add data rows
  persons.forEach(person => {
    const row = worksheet.addRow({
      personId: person.id,
      name: person.name || '-',
      phone: person.phone || '-',
      email: person.email || '-',
      instagramId: person.instagramId || '-',
      organization: person.organizationName || person.organization || '-',
      owner: person.ownerDisplayName || person.manager || '-',
      label: person.label?.name || '-',
      source: person.source || '-',
      category: person.categoryName || person.category || '-',
      venue: person.venue || '-',
      eventDate: person.eventDate || '-',
      leadDate: person.leadDate || person.createdDate || '-',
      createdDate: person.createdAt ? new Date(person.createdAt).toLocaleString() : '-',
      updatedDate: person.updatedAt ? new Date(person.updatedAt).toLocaleString() : '-',
    });

    // Make the Name column (column B, index 2) bold for each data row
    const nameCell = row.getCell(2); // Column B is index 2 (1-indexed)
    nameCell.font = { bold: true };
  });

  // Generate Excel file and download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.URL.revokeObjectURL(url);
};

