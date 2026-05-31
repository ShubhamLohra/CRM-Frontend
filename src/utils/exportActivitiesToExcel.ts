import ExcelJS from 'exceljs';
import type { Activity } from '../services/activities';

export const exportActivitiesToExcel = async (
  activities: Activity[],
  filename: string = `activities_export_${new Date().toISOString().split('T')[0]}.xlsx`
) => {
  // Create workbook and worksheet
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Activities');

  // Define column headers
  const headers = [
    'Activity ID',
    'Subject',
    'Category',
    'Type',
    'Priority',
    'Status',
    'Done',
    'Assigned User',
    'Notes',
    'Date',
    'Due Date',
    'Start Time',
    'End Time',
    'DateTime',
    'Person ID',
    'Deal ID',
    'Deal Name',
    'Organization',
    'Organization ID',
    'Instagram ID',
    'Phone',
    'Call Type',
    'Schedule By',
    'Has Attachment',
    'Created Date',
    'Updated Date',
  ];

  // Add headers with bold styling
  worksheet.addRow(headers);
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  // Add data rows
  activities.forEach(activity => {
    worksheet.addRow([
      activity.id,
      activity.subject || '-',
      activity.category || '-',
      activity.type || '-',
      activity.priority || '-',
      activity.status || '-',
      activity.done ? 'Yes' : 'No',
      activity.assignedUser || '-',
      activity.notes || '-',
      activity.date || '-',
      activity.dueDate || '-',
      activity.startTime || '-',
      activity.endTime || '-',
      activity.dateTime || '-',
      activity.personId || '-',
      activity.dealId || '-',
      activity.dealName || '-',
      activity.organization || '-',
      activity.organizationId || '-',
      activity.instagramId || '-',
      activity.phone || '-',
      activity.callType || '-',
      activity.scheduleBy || '-',
      activity.attachmentUrl ? 'Yes' : 'No',
      activity.createdAt ? new Date(activity.createdAt).toLocaleString() : '-',
      activity.updatedAt ? new Date(activity.updatedAt).toLocaleString() : '-',
    ]);
  });

  // Set column widths for better readability
  worksheet.columns = [
    { width: 12 }, // Activity ID
    { width: 40 }, // Subject
    { width: 20 }, // Category
    { width: 15 }, // Type
    { width: 12 }, // Priority
    { width: 15 }, // Status
    { width: 8 },  // Done
    { width: 20 }, // Assigned User
    { width: 50 }, // Notes
    { width: 15 }, // Date
    { width: 15 }, // Due Date
    { width: 12 }, // Start Time
    { width: 12 }, // End Time
    { width: 20 }, // DateTime
    { width: 12 }, // Person ID
    { width: 12 }, // Deal ID
    { width: 30 }, // Deal Name
    { width: 25 }, // Organization
    { width: 15 }, // Organization ID
    { width: 20 }, // Instagram ID
    { width: 15 }, // Phone
    { width: 15 }, // Call Type
    { width: 20 }, // Schedule By
    { width: 15 }, // Has Attachment
    { width: 20 }, // Created Date
    { width: 20 }, // Updated Date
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

