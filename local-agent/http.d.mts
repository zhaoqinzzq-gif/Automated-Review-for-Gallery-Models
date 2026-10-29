import type { IncomingMessage, ServerResponse } from 'node:http'
export function sendJson(response: ServerResponse, status: number, body: unknown): void
export function readBody(request: IncomingMessage, max?: number): Promise<any>
export function serveFile(request: IncomingMessage, response: ServerResponse, root: string, relative: string, modelOnly?: boolean): void
