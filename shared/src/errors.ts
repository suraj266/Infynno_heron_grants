/** The body of every error response, from the web app API and the public API alike. */
export interface ErrorBody {
  error: {
    /** Stable and meant for code, such as `stale_version`. */
    code: string;
    /** A sentence that can be shown to a person. */
    message: string;
    /** Extra facts, such as the message for each invalid field in `fields`. */
    details?: Record<string, unknown>;
    /** Finds this request in the logs. */
    request_id: string;
  };
}
