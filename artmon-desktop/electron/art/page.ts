export interface FetchInit {
  method: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface PortalPage {
  fetch(url: string, init: FetchInit): Promise<{ ok: boolean; text: string }>;
  goto(url: string): Promise<void>;
  csrfToken(): Promise<string>;
}
