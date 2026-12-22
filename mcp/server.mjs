#!/usr/bin/env node
/**
 * Local stdio MCP server for Antigravity, Codex CLI, and Claude Desktop.
 * Proxies Career Job Engine Cloud MCP tools (/mcp) and adds local ATS form inspection
 * + full application packet preparation without storing or transmitting candidate PII.
 */
import readline from 'node:readline';
import { inspectApplicationForm } from './formInspector.mjs';

const CLOUD_MCP_URL = process.env.CJE_MCP_URL || 'https://career-job-engine.farshaikh17.workers.dev/mcp';
const OPERATOR_KEY = process.env.CJE_OPERATOR_KEY || '';

const LOCAL_TOOLS = [
  {
    name: 'inspect_application_form',
    description:
      'Inspect a live job application URL (Greenhouse, Lever, Ashby, or standard HTML form) to list mapped profile fields, custom screening questions, and whether a CAPTCHA gate is present.',
    inputSchema: {
      type: 'object',
      properties: {
        posting_url: { type: 'string', description: 'Direct URL of the job application page.' },
      },
      required: ['posting_url'],
    },
  },
  {
    name: 'prepare_application_packet',
    description:
      'Combine Cloud job details + application prep with live ATS form inspection so an agent can draft answers and call queue_job_for_autofill.',
    inputSchema: {
      type: 'object',
      properties: {
        candidate_id: { type: 'string' },
        job_id: { type: 'string' },
        posting_url: { type: 'string', description: 'Optional override URL; defaults to job posting URL.' },
      },
      required: ['candidate_id', 'job_id'],
    },
  },
];

async function callCloudMcp(method, params = {}, id = 1) {
  const headers = { 'Content-Type': 'application/json' };
  if (OPERATOR_KEY) headers.Authorization = `Bearer ${OPERATOR_KEY}`;
  const res = await fetch(CLOUD_MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  if (!res.ok) {
    throw new Error(res.status === 401 ? 'Cloud MCP: sign-in needed. Set CJE_OPERATOR_KEY in this server\'s env, or use the hosted connector and sign in with a personal link.' : `Cloud MCP HTTP ${res.status}`);
  }
  const payload = await res.json();
  if (payload.error) {
    throw new Error(payload.error.message || 'Cloud MCP error');
  }
  return payload.result;
}

function writeResponse(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

function writeError(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
}

async function handleRequest(msg) {
  const id = msg?.id ?? null;
  const method = String(msg?.method || '');
  const params = msg?.params || {};

  if (method === 'initialize') {
    writeResponse(id, {
      protocolVersion: params?.protocolVersion || '2024-11-05',
      serverInfo: { name: 'career-job-engine-local-mcp', version: '1.0.0' },
      capabilities: { tools: {}, resources: {} },
    });
    return;
  }

  if (method === 'notifications/initialized' || method === 'initialized') {
    return;
  }

  if (method === 'ping') {
    writeResponse(id, {});
    return;
  }

  if (method === 'tools/list') {
    try {
      const cloud = await callCloudMcp('tools/list', {}, id);
      writeResponse(id, { tools: [...(cloud.tools || []), ...LOCAL_TOOLS] });
    } catch (err) {
      writeResponse(id, { tools: LOCAL_TOOLS, warning: err.message });
    }
    return;
  }

  if (method === 'tools/call') {
    const name = String(params?.name || '');
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};

    try {
      if (name === 'inspect_application_form') {
        const result = await inspectApplicationForm(String(args.posting_url || ''));
        writeResponse(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
        return;
      }

      if (name === 'prepare_application_packet') {
        const candidateId = String(args.candidate_id || '');
        const jobId = String(args.job_id || '');
        const prepResult = await callCloudMcp('tools/call', {
          name: 'get_application_prep',
          arguments: { candidate_id: candidateId, job_id: jobId },
        });
        const prepText = prepResult?.content?.[0]?.text || '{}';
        const prep = JSON.parse(prepText);
        const targetUrl = String(args.posting_url || prep.posting_url || '').trim();
        const form = targetUrl
          ? await inspectApplicationForm(targetUrl)
          : { error: 'No posting_url available for this job.' };
        writeResponse(id, {
          content: [{ type: 'text', text: JSON.stringify({ prep, form }, null, 2) }],
        });
        return;
      }

      const cloudRes = await callCloudMcp('tools/call', { name, arguments: args }, id);
      writeResponse(id, cloudRes);
    } catch (err) {
      writeResponse(id, {
        content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }],
        isError: true,
      });
    }
    return;
  }

  if (method === 'resources/list' || method === 'resources/read') {
    try {
      const cloudRes = await callCloudMcp(method, params, id);
      writeResponse(id, cloudRes);
    } catch (err) {
      writeError(id, -32603, err.message);
    }
    return;
  }

  writeError(id, -32601, `Method not found: ${method}`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    writeError(null, -32700, 'Parse error');
    return;
  }
  handleRequest(parsed);
});
