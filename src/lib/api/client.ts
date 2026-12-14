export type ApiErrorPayload = {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
  };
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;

  constructor(
    message: string,
    code: string,
    status: number,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

export type ApiRequestOptions = {
  accessToken?: string | null;
  /** Non-2xx statuses that still carry the endpoint's normal response body. */
  acceptStatuses?: number[];
  body?: unknown;
  headers?: HeadersInit;
  idempotencyKey?: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type ApiClientOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

const configuredBaseUrl = () => process.env.EXPO_PUBLIC_TREVIO_API_URL?.trim();
const DEFAULT_TIMEOUT_MS = 12_000;

function parseError(status: number, payload: ApiErrorPayload): ApiError {
  const error = payload?.error;
  return new ApiError(
    error?.message || (status === 401 ? 'Sua sessão expirou.' : 'Não foi possível concluir a solicitação.'),
    error?.code || (status === 401 ? 'UNAUTHORIZED' : 'API_ERROR'),
    status,
    error?.requestId,
  );
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? configuredBaseUrl())?.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;
  const defaultTimeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request<T>(path: string, requestOptions: ApiRequestOptions = {}): Promise<T> {
    if (!baseUrl) {
      throw new ApiError(
        'A API Trevio não está configurada neste app.',
        'API_NOT_CONFIGURED',
        0,
      );
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(new Error('Request timed out')),
      requestOptions.timeoutMs ?? defaultTimeout,
    );
    const abortFromCaller = () => controller.abort(requestOptions.signal?.reason);
    requestOptions.signal?.addEventListener('abort', abortFromCaller, { once: true });

    const headers = new Headers(requestOptions.headers);
    headers.set('Accept', 'application/json');
    if (requestOptions.accessToken) {
      headers.set('Authorization', `Bearer ${requestOptions.accessToken}`);
    }
    if (requestOptions.body !== undefined) headers.set('Content-Type', 'application/json');
    if (requestOptions.idempotencyKey) {
      headers.set('Idempotency-Key', requestOptions.idempotencyKey);
    }

    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method: requestOptions.method ?? 'GET',
        headers,
        body: requestOptions.body === undefined ? undefined : JSON.stringify(requestOptions.body),
        signal: controller.signal,
      });

      const payload: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);
      const accepted = response.ok || requestOptions.acceptStatuses?.includes(response.status) === true;
      if (!accepted) throw parseError(response.status, (payload ?? {}) as ApiErrorPayload);
      return payload as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (controller.signal.aborted) {
        throw new ApiError('A solicitação à API expirou.', 'REQUEST_TIMEOUT', 0);
      }
      throw new ApiError('Não foi possível conectar à API Trevio.', 'NETWORK_ERROR', 0);
    } finally {
      clearTimeout(timeoutId);
      requestOptions.signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  return { request };
}

export const trevioApi = createApiClient();
