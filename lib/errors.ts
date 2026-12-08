export class ServiceError extends Error {
  constructor(message: string, readonly status = 502) { super(message); }
}

export class NotFoundError extends ServiceError {
  constructor(message = "Token or pool data was not found by CoinGecko.") { super(message, 404); }
}

export class ConfigurationError extends ServiceError {
  constructor(detail: string) {
    console.error(`[configuration] ${detail}`);
    super("Service configuration error", 503);
  }
}

export class InspectionTimeoutError extends ServiceError {
  constructor() { super("Inspection timed out, retry shortly.", 408); }
}

export function publicError(error: unknown): { error: string; status: number } {
  if (error instanceof ServiceError) return { error: error.message, status: error.status };
  // Never relay arbitrary exception text, request objects or upstream bodies.
  return { error: "Service request failed. Retry shortly.", status: 502 };
}
