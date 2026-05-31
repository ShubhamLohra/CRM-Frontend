export interface Label {
  id: number;
  name: string;
  color?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface LabelCreateRequest {
  name: string;
  color?: string | null;
}

export interface LabelUpdateRequest {
  name?: string;
  color?: string | null;
}

