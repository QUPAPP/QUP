/**
 * How a page asks the API to create or locate a session it then opens. The
 * answer is good for one visit: kept in the cache, it would send the student's
 * next visit straight to the session they finished a minute ago. A refusal is
 * an answer too, so it is not asked for again.
 */
export const START_SESSION_QUERY = { retry: false, staleTime: 0, gcTime: 0 } as const;
