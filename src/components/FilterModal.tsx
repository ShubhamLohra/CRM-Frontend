import { useState, useRef, useEffect } from 'react';
import './FilterModal.css';

export interface FilterCondition {
  id: string;
  field: string;
  operator: string;
  value: string;
}

interface FilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (allConditions: FilterCondition[], anyConditions: FilterCondition[], filterName: string, visibility?: string) => void;
  availableFields: Array<{ value: string; label: string; type: 'text' | 'select' | 'date' }>;
  fieldOptions?: Record<string, string[]>;
  defaultFilterName?: string;
  entityLabel?: string;
  showVisibility?: boolean;
}

const OPERATORS = {
  text: [
    { value: 'equals', label: 'is' },
    { value: 'contains', label: 'contains' },
    { value: 'startsWith', label: 'starts with' },
  ],
  select: [
    { value: 'equals', label: 'is' },
    { value: 'notEquals', label: 'is not' },
  ],
  date: [
    { value: 'equals', label: 'is' },
    { value: 'after', label: 'is after' },
    { value: 'before', label: 'is before' },
    { value: 'between', label: 'is between' },
  ],
};

export default function FilterModal({
  isOpen,
  onClose,
  onSave,
  availableFields,
  fieldOptions = {},
  defaultFilterName = 'Person',
  entityLabel = 'Person',
  showVisibility = true,
}: FilterModalProps) {
  const [allConditions, setAllConditions] = useState<FilterCondition[]>([
    { id: '1', field: '', operator: 'equals', value: '' },
  ]);
  const [anyConditions, setAnyConditions] = useState<FilterCondition[]>([]);
  const [filterName, setFilterName] = useState(defaultFilterName);
  const [visibility, setVisibility] = useState('Private');
  const [fieldSearchQuery, setFieldSearchQuery] = useState('');
  const [openFieldDropdownId, setOpenFieldDropdownId] = useState<string | null>(null);
  const fieldDropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (fieldDropdownRef.current && !fieldDropdownRef.current.contains(event.target as Node)) {
        setOpenFieldDropdownId(null);
      }
    };

    if (openFieldDropdownId) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [openFieldDropdownId]);

  // Reset state when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setAllConditions([{ id: '1', field: '', operator: 'equals', value: '' }]);
      setAnyConditions([]);
      setFilterName(defaultFilterName);
      setVisibility('Private');
      setFieldSearchQuery('');
      setOpenFieldDropdownId(null);
    }
  }, [isOpen, defaultFilterName]);

  if (!isOpen) return null;

  const handleAddAllCondition = () => {
    setAllConditions([
      ...allConditions,
      { id: Date.now().toString(), field: '', operator: 'equals', value: '' },
    ]);
  };

  const handleAddAnyCondition = () => {
    setAnyConditions([
      ...anyConditions,
      { id: Date.now().toString(), field: '', operator: 'equals', value: '' },
    ]);
  };

  const handleRemoveAllCondition = (id: string) => {
    setAllConditions(allConditions.filter(c => c.id !== id));
  };

  const handleRemoveAnyCondition = (id: string) => {
    setAnyConditions(anyConditions.filter(c => c.id !== id));
  };

  const handleAllConditionChange = (id: string, key: keyof FilterCondition, value: string) => {
    setAllConditions(
      allConditions.map(c => {
        if (c.id === id) {
          const updated = { ...c, [key]: value };
          // Reset operator and value when field changes
          if (key === 'field') {
            const field = availableFields.find(f => f.value === value);
            const defaultOp = OPERATORS[field?.type || 'text'][0].value;
            return { ...updated, operator: defaultOp, value: '' };
          }
          return updated;
        }
        return c;
      })
    );
  };

  const handleAnyConditionChange = (id: string, key: keyof FilterCondition, value: string) => {
    setAnyConditions(
      anyConditions.map(c => {
        if (c.id === id) {
          const updated = { ...c, [key]: value };
          // Reset operator and value when field changes
          if (key === 'field') {
            const field = availableFields.find(f => f.value === value);
            const defaultOp = OPERATORS[field?.type || 'text'][0].value;
            return { ...updated, operator: defaultOp, value: '' };
          }
          return updated;
        }
        return c;
      })
    );
  };

  const handleSave = () => {
    const validAllConditions = allConditions.filter(c => c.field && c.value);
    const validAnyConditions = anyConditions.filter(c => c.field && c.value);
    
    if (validAllConditions.length > 0 || validAnyConditions.length > 0) {
      onSave(validAllConditions, validAnyConditions, filterName, visibility);
      onClose();
    }
  };

  // Filter fields based on search query
  const filteredFields = availableFields.filter(field =>
    field.label.toLowerCase().includes(fieldSearchQuery.toLowerCase()) ||
    field.value.toLowerCase().includes(fieldSearchQuery.toLowerCase())
  );

  const getFieldType = (fieldValue: string) => {
    const field = availableFields.find(f => f.value === fieldValue);
    return field?.type || 'text';
  };

  const renderValueInput = (condition: FilterCondition, onChange: (id: string, key: keyof FilterCondition, value: string) => void) => {
    const field = availableFields.find(f => f.value === condition.field);
    const type = field?.type || 'text';

    if (type === 'select') {
      const options = fieldOptions[condition.field] || [];
      if (options.length === 0) {
        // Show a disabled select with a message when no options are available
        return (
          <select
            disabled
            className="filter-value-input"
            style={{ opacity: 0.6, cursor: 'not-allowed' }}
            title="No options available. Please ensure filter metadata is loaded."
          >
            <option value="">No options available</option>
          </select>
        );
      }
      return (
        <select
          value={condition.value}
          onChange={e => onChange(condition.id, 'value', e.target.value)}
          className="filter-value-input"
        >
          <option value="">Select value...</option>
          {options.map(opt => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      );
    }

    if (type === 'date') {
      return (
        <input
          type="date"
          value={condition.value}
          onChange={e => onChange(condition.id, 'value', e.target.value)}
          className="filter-value-input"
        />
      );
    }

    return (
      <input
        type="text"
        value={condition.value}
        onChange={e => onChange(condition.id, 'value', e.target.value)}
        placeholder="Enter value..."
        className="filter-value-input"
      />
    );
  };

  const renderFieldDropdown = (condition: FilterCondition, conditionType: 'all' | 'any') => {
    const isOpen = openFieldDropdownId === condition.id;
    const selectedField = availableFields.find(f => f.value === condition.field);
    
    return (
      <div className="filter-field-dropdown-wrapper" ref={fieldDropdownRef}>
        <div
          className="filter-field-select-trigger"
          onClick={() => {
            setOpenFieldDropdownId(isOpen ? null : condition.id);
            setFieldSearchQuery('');
          }}
        >
          {selectedField ? selectedField.label : 'Select field'}
          <span className="dropdown-arrow">▼</span>
        </div>
        {isOpen && (
          <div className="filter-field-dropdown">
            <div className="filter-field-search">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM13 13l-3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              <input
                type="text"
                placeholder="Select field"
                value={fieldSearchQuery}
                onChange={(e) => {
                  e.stopPropagation();
                  setFieldSearchQuery(e.target.value);
                }}
                onClick={(e) => e.stopPropagation()}
                autoFocus
              />
            </div>
            <div className="filter-field-options">
              {filteredFields.length > 0 ? (
                filteredFields.map(field => (
                  <div
                    key={field.value}
                    className={`filter-field-option ${condition.field === field.value ? 'selected' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (conditionType === 'all') {
                        handleAllConditionChange(condition.id, 'field', field.value);
                      } else {
                        handleAnyConditionChange(condition.id, 'field', field.value);
                      }
                      setOpenFieldDropdownId(null);
                      setFieldSearchQuery('');
                    }}
                  >
                    {field.label}
                  </div>
                ))
              ) : (
                <div className="filter-field-option no-results">No fields found</div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderConditionRow = (condition: FilterCondition, index: number, conditionType: 'all' | 'any', onRemove: (id: string) => void, onChange: (id: string, key: keyof FilterCondition, value: string) => void) => {
    const getOperators = (fieldValue: string) => {
      const type = getFieldType(fieldValue);
      return OPERATORS[type] || OPERATORS.text;
    };

    return (
      <div key={condition.id} className="condition-row">
        <span className="condition-label">{index === 0 ? 'WHERE' : conditionType === 'all' ? 'AND' : 'OR'}</span>
        
        <div className="filter-entity-select">
          <span className="filter-entity-label">{entityLabel}</span>
        </div>
        
        {renderFieldDropdown(condition, conditionType)}

        {condition.field && (
          <>
            <select
              value={condition.operator}
              onChange={e => onChange(condition.id, 'operator', e.target.value)}
              className="filter-operator-select"
            >
              {getOperators(condition.field).map(op => (
                <option key={op.value} value={op.value}>
                  {op.label}
                </option>
              ))}
            </select>

            {renderValueInput(condition, onChange)}
          </>
        )}

        <button
          className="remove-condition-button"
          onClick={() => onRemove(condition.id)}
          title="Remove condition"
        >
          🗑️
        </button>
      </div>
    );
  };

  return (
    <div className="filter-modal-overlay" onClick={onClose}>
      <div className="filter-modal" onClick={e => e.stopPropagation()}>
        <div className="filter-modal-header">
          <h2>Create new filter</h2>
          <button className="close-button" onClick={onClose}>×</button>
        </div>

        <div className="filter-modal-content">
          <div className="filter-section">
            <div className="filter-section-header">
              <h3>Match ALL of these conditions</h3>
              <span className="info-icon" title="All conditions must be met">ℹ️</span>
            </div>

            {allConditions.map((condition, index) =>
              renderConditionRow(condition, index, 'all', handleRemoveAllCondition, handleAllConditionChange)
            )}

            <button className="add-condition-button" onClick={handleAddAllCondition}>
              + Add condition
            </button>
          </div>

          <div className="filter-section">
            <div className="filter-section-header">
              <h3>And match ANY of these conditions</h3>
              <span className="info-icon" title="At least one condition must be met">ℹ️</span>
            </div>

            {anyConditions.length > 0 ? (
              anyConditions.map((condition, index) =>
                renderConditionRow(condition, index, 'any', handleRemoveAnyCondition, handleAnyConditionChange)
              )
            ) : (
              <div className="no-conditions-message">No conditions added yet</div>
            )}

            <button className="add-condition-button" onClick={handleAddAnyCondition}>
              + Add condition
            </button>
          </div>

          <div className="filter-settings">
            <div className="filter-setting-row">
              <label>Filter name:</label>
              <input
                type="text"
                value={filterName}
                onChange={e => setFilterName(e.target.value)}
                className="filter-name-input"
                placeholder="Enter filter name..."
              />
            </div>
            {showVisibility && (
              <div className="filter-setting-row">
                <label>Visibility:</label>
                <select
                  value={visibility}
                  onChange={e => setVisibility(e.target.value)}
                  className="filter-visibility-select"
                >
                  <option value="Private">🔒 Private</option>
                  <option value="Public">🌐 Public</option>
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="filter-modal-footer">
          <button className="preview-button">Preview</button>
          <button className="save-button" onClick={handleSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

