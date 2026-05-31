import type { CrossPipelineSiblingSummary, DealStatus } from '../types/deal';

type PipelineLabelSource = {
  pipelineName?: string | null;
  pipelineId?: number | null;
};

type StageLabelSource = {
  stageName?: string | null;
  stageId?: number | null;
};

export function formatCrossPipelinePipelineLabel(source: PipelineLabelSource): string {
  if (source.pipelineName?.trim()) {
    return source.pipelineName.trim();
  }
  if (source.pipelineId != null) {
    return `Pipeline ${source.pipelineId}`;
  }
  return '—';
}

export function formatCrossPipelineStageLabel(
  source: StageLabelSource,
  transform?: (stageName: string) => string,
): string {
  if (source.stageName?.trim()) {
    const name = source.stageName.trim();
    return transform ? transform(name) : name;
  }
  if (source.stageId != null) {
    return `Stage ${source.stageId}`;
  }
  return '—';
}

export function formatCrossPipelineOwnerLabel(
  sibling: Pick<CrossPipelineSiblingSummary, 'ownerDisplayName' | 'ownerId'>,
): string {
  if (sibling.ownerDisplayName?.trim()) {
    return sibling.ownerDisplayName.trim();
  }
  if (sibling.ownerId != null) {
    return `User #${sibling.ownerId}`;
  }
  return 'Unassigned';
}

export function formatCrossPipelineStatusLabel(status: DealStatus | string | null | undefined): string {
  if (status === 'IN_PROGRESS') return 'Open';
  if (status === 'WON') return 'Won';
  if (status === 'LOST') return 'Lost';
  return status ? String(status) : '—';
}

export function getCrossPipelineStatusBadgeStyle(
  status: DealStatus | string | null | undefined,
): { background: string; color: string } {
  if (status === 'WON') return { background: '#dcfce7', color: '#166534' };
  if (status === 'LOST') return { background: '#fee2e2', color: '#991b1b' };
  return { background: '#e0f2fe', color: '#075985' };
}
