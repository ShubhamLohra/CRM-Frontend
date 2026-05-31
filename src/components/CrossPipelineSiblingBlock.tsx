import type { CrossPipelineSiblingSummary } from '../types/deal';
import {
  formatCrossPipelineOwnerLabel,
  formatCrossPipelinePipelineLabel,
  formatCrossPipelineStageLabel,
  formatCrossPipelineStatusLabel,
  getCrossPipelineStatusBadgeStyle,
} from '../utils/crossPipelineSiblingDisplay';
import { MISSING_ON_TBS_CAPTION, shouldShowCrossPipelineMissingCaption } from '../utils/brideSidePipeline';

interface CrossPipelineSiblingBlockProps {
  /** From deal.crossPipelineSibling — undefined if backend did not embed the field. */
  sibling: CrossPipelineSiblingSummary | null | undefined;
  sourcePipelineId?: number | null;
  personId?: number | null;
  formatCurrency: (value: number) => string;
  transformStageName?: (stageName: string, pipelineId: number | null) => string;
}

export default function CrossPipelineSiblingBlock({
  sibling,
  sourcePipelineId,
  personId,
  formatCurrency,
  transformStageName,
}: CrossPipelineSiblingBlockProps) {
  const showMissingCaption = shouldShowCrossPipelineMissingCaption(sourcePipelineId, personId);

  // Field not embedded in deals API response (legacy backend) — render nothing.
  if (sibling === undefined) return null;

  if (sibling === null && showMissingCaption) {
    return <div className="kanban-card-missing-on-tbs">{MISSING_ON_TBS_CAPTION}</div>;
  }

  if (!sibling) return null;

  const pipelineLabel = formatCrossPipelinePipelineLabel(sibling);
  const stageLabel = formatCrossPipelineStageLabel(sibling, (name) =>
    transformStageName ? transformStageName(name, sibling.pipelineId ?? null) : name,
  );
  const ownerLabel = formatCrossPipelineOwnerLabel(sibling);
  const valueDisplay = formatCurrency(sibling.value ?? 0);
  const statusLabel = formatCrossPipelineStatusLabel(sibling.status);
  const statusBadgeStyle = getCrossPipelineStatusBadgeStyle(sibling.status);

  return (
    <div
      className="kanban-card-cross-pipeline-sibling"
      style={{
        marginTop: 6,
        padding: '6px 8px',
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        fontSize: 11,
        lineHeight: 1.45,
        color: '#475569',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
      title={`Linked deal in ${pipelineLabel}`}
    >
      <div style={{ fontWeight: 600, color: '#334155' }}>In {pipelineLabel}</div>
      <div>
        <span style={{ color: '#64748b' }}>Stage: </span>
        <span style={{ color: '#0f172a' }}>{stageLabel}</span>
      </div>
      <div>
        <span style={{ color: '#64748b' }}>Value: </span>
        <span style={{ color: '#0f172a' }}>{valueDisplay}</span>
      </div>
      <div>
        <span style={{ color: '#64748b' }}>Owner: </span>
        <span style={{ color: '#0f172a' }}>{ownerLabel}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <span style={{ color: '#64748b' }}>Status: </span>
        <span
          style={{
            display: 'inline-block',
            padding: '1px 6px',
            borderRadius: 999,
            fontSize: 10,
            fontWeight: 600,
            lineHeight: 1.4,
            ...statusBadgeStyle,
          }}
        >
          {statusLabel}
        </span>
      </div>
    </div>
  );
}
