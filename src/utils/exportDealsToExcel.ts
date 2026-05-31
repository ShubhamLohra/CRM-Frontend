import ExcelJS from 'exceljs';
import type { Deal } from '../types/deal';
import type { Person } from '../types/person';
import type { Organization } from '../types/organization';
import type { Pipeline, Stage } from '../types/pipeline';
import type { User } from '../types/user';

interface ExportDealData {
  deal: Deal;
  person: Person | null;
  organization: Organization | null;
  pipeline: Pipeline | null;
  stage: Stage | null;
  owner: User | null;
}

export const exportDealsToExcel = async (
  dealsData: ExportDealData[],
  filename: string = `deals_export_${new Date().toISOString().split('T')[0]}.xlsx`
) => {
  // Create workbook and worksheet
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Deals');

  // Define column headers
  const headers = [
    'Deal ID',
    'Deal Name',
    'Deal Value (₹)',
    'Status',
    'Source',
    'Sub Source',
    'Label',
    'Person Name',
    'Person Phone',
    'Person Email',
    'Person Instagram ID',
    'Organization',
    'Pipeline',
    'Stage',
    'Event Type',
    'Venue',
    'Event Date',
    'Event Dates',
    'Commission Amount (₹)',
    'Created Date',
    'Updated Date',
    'Created By',
    'Owner',
    'Referenced Deal ID',
    'Referenced Pipeline ID',
  ];

  // Add headers with bold styling
  worksheet.addRow(headers);
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  // Add data rows
  dealsData.forEach(({ deal, person, organization, pipeline, stage, owner }) => {
    worksheet.addRow([
      deal.id,
      deal.name || '-',
      deal.value || 0,
      deal.status,
      deal.source || '-',
      deal.subSource || '-',
      deal.label?.name || '-',
      person?.name || '-',
      person?.phone || '-',
      person?.email || '-',
      person?.instagramId || '-',
      organization?.name || '-',
      pipeline?.name || '-',
      stage?.name || '-',
      deal.eventType || '-',
      deal.venue || '-',
      deal.eventDate || '-',
      deal.eventDates?.join(', ') || '-',
      deal.commissionAmount || 0,
      deal.createdAt ? new Date(deal.createdAt).toLocaleString() : '-',
      deal.updatedAt ? new Date(deal.updatedAt).toLocaleString() : '-',
      deal.createdByName || '-',
      owner ? `${owner.firstName} ${owner.lastName}`.trim() : '-',
      deal.referencedDealId || '-',
      deal.referencedPipelineId || '-',
    ]);
  });

  // Set column widths for better readability
  worksheet.columns = [
    { width: 10 }, // Deal ID
    { width: 30 }, // Deal Name
    { width: 15 }, // Deal Value
    { width: 12 }, // Status
    { width: 12 }, // Source
    { width: 15 }, // Sub Source
    { width: 15 }, // Label
    { width: 25 }, // Person Name
    { width: 15 }, // Person Phone
    { width: 25 }, // Person Email
    { width: 20 }, // Person Instagram ID
    { width: 25 }, // Organization
    { width: 20 }, // Pipeline
    { width: 20 }, // Stage
    { width: 15 }, // Event Type
    { width: 20 }, // Venue
    { width: 15 }, // Event Date
    { width: 30 }, // Event Dates
    { width: 18 }, // Commission Amount
    { width: 20 }, // Created Date
    { width: 20 }, // Updated Date
    { width: 20 }, // Created By
    { width: 20 }, // Owner
    { width: 18 }, // Referenced Deal ID
    { width: 20 }, // Referenced Pipeline ID
  ];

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

