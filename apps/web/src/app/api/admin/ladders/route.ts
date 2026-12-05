import { createLadder, createLadderRequest } from "@/server/admin";
import { errorResponse, handleJson } from "@/server/http";

// Creating a ladder sends one transaction per rung and waits for each.
export const maxDuration = 120;

export function POST(request: Request) {
  const token = /^Bearer (.{24,200})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return Promise.resolve(errorResponse("token", "Enter the admin token.", 401));
  return handleJson(request, createLadderRequest, (input) => createLadder(input, token));
}
