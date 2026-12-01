// Only statuses that mean the request was not processed are retried. A status
// cannot prove the request was not processed, but this is the standard
// not-processed set; other statuses and network failures surface at once.
export const isRetryableStatus = (status: number): boolean =>
  status === 408 || status === 409 || status === 429 || (status >= 500 && status <= 599 && status !== 501);
