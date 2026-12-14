import type { FastifyInstance } from "fastify";

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function registerErrors(app: FastifyInstance): void {
  app.setErrorHandler<{ statusCode?: number; code?: string; validation?: unknown }>(
    (error, request, reply) => {
      const publicError = error instanceof ApiError;
      const isValidation = Boolean(error.validation) || error.statusCode === 400;
      const status = publicError
        ? error.statusCode
        : isValidation
          ? 400
          : error.statusCode === 413
            ? 413
            : 500;
      const code = publicError
        ? error.code
        : status === 400
          ? "VALIDATION_ERROR"
          : status === 413
            ? "PAYLOAD_TOO_LARGE"
            : "INTERNAL_ERROR";
      const message = publicError
        ? error.message
        : status === 400
          ? "Invalid request payload"
          : status === 413
            ? "Request payload is too large"
            : "An internal error occurred";
      if (status >= 500) {
        // Raw SDK error messages/stacks can contain SQL, URLs or credentials.
        request.log.error({ errorCode: error.code ?? "UNEXPECTED_ERROR" }, "Request failed");
      }
      void reply.code(status).send({ error: { code, message, requestId: request.id } });
    },
  );
  app.setNotFoundHandler((request, reply) => {
    void reply.code(404).send({
      error: { code: "NOT_FOUND", message: "Resource not found", requestId: request.id },
    });
  });
}
