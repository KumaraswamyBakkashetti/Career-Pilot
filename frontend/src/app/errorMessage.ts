import { ApiError } from "../api/client";

const MESSAGES: Record<string, string> = {
  DEPENDENCY_UNAVAILABLE:
    "Private student services are temporarily unavailable.",
  INVALID_CREDENTIALS:
    "That email and password did not match. Please try again.",
  ACCOUNT_EXISTS: "An account with that email already exists. Try signing in.",
  RATE_LIMITED: "Too many attempts. Please wait a few minutes and try again.",
  MAIL_NOT_CONFIGURED:
    "This server cannot send email yet. Ask the person who runs it for help.",
  RESET_LINK_INVALID:
    "This link was used already or has expired. Ask for a new one.",
  AUTHENTICATION_REQUIRED: "Your session ended. Sign in, then try again.",
  NETWORK_ERROR:
    "The server could not be reached. Check your connection, then try again.",
};

export const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? (MESSAGES[error.code] ??
      "The request could not be completed. Check the supplied information.")
    : "The request could not be completed.";
