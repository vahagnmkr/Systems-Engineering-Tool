export type ApiSuccess<T> = {
  data: T;
  error: null;
};

export type ApiError = {
  data: null;
  error: {
    message: string;
    code: string;
  };
};

export type PaginatedApiSuccess<T> = {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    [key: string]: unknown;
  };
  error: null;
};

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export type AnalysisJobType =
  | 'REQUIREMENT_ANALYSIS'
  | 'ARCHITECTURE_ANALYSIS'
  | 'ARCHITECTURE_GENERATION';

export type ArchitectureAnalysisStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
