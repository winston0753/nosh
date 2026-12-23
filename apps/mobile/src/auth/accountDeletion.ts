/** What to tell the user when DELETE /v1/me/account does not succeed. */
export function accountDeletionErrorMessage(error: unknown): string {
  const { code, status } = (typeof error === 'object' && error !== null ? error : {}) as {
    code?: string;
    status?: number;
  };
  if (code === 'account_deletion_unavailable') {
    return 'Account deletion is not available right now. Nothing was deleted.';
  }
  if (code === 'identity_deletion_failed') {
    return 'Your Nosh data was deleted, but your sign-in was not. Choose "Delete my account" again to finish.';
  }
  if (status === 401) {
    return 'Your sign-in has expired. Sign in again, then delete your account.';
  }
  // The request may have reached the server; repeating it is safe.
  return 'We could not confirm that your account was deleted. Check your connection and try again.';
}
