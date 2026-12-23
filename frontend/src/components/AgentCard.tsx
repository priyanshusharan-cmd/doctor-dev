import { Bot } from 'lucide-react';
import { CopyButton } from './ui';

const MCP_CONFIG = `{
  "mcpServers": {
    "doctor-dev": {
      "command": "node",
      "args": ["/path/to/doctor-dev/backend/dist/cli/index.js", "mcp"]
    }
  }
}`;

const TOOLS = [
  ['review_changes', 'which files it just edited have no tests, and what is wrong in them'],
  ['scan_repository', 'the score and every finding, most severe first'],
  ['explain_finding', 'the evidence behind one finding, and the fix'],
  ['suggest_tests', 'the cases worth covering in a file, in the framework you use'],
] as const;

/** Setup for coding agents: the same checks over the Model Context Protocol. */
export default function AgentCard() {
  return (
    <section className="nb-card no-print">
      <div className="nb-band bg-pilot">
        <Bot className="w-5 h-5" strokeWidth={2.5} />
        <div>
          <h3 className="text-lg font-black text-ink leading-tight">Give it to your coding agent</h3>
          <p className="text-xs font-bold text-ink/80">An MCP server, so an agent can check its own work before it says it is done.</p>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-5">
        <dl className="lg:col-span-2 p-4 space-y-3 border-b-3 lg:border-b-0 lg:border-r-3 border-ink">
          {TOOLS.map(([name, what]) => (
            <div key={name}>
              <dt className="font-mono text-sm font-bold text-ink">{name}</dt>
              <dd className="text-sm text-muted leading-snug">{what}</dd>
            </div>
          ))}
        </dl>
        <div className="lg:col-span-3 min-w-0 p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-sm font-extrabold text-ink">MCP configuration <span className="font-medium text-muted text-xs">after <code>npm run build</code></span></p>
            <CopyButton text={MCP_CONFIG} label="Copy MCP configuration" />
          </div>
          <pre className="nb-code border-2 border-ink">{MCP_CONFIG}</pre>
          <p className="text-xs text-muted mt-2">Runs on this machine, reads only, and sends nothing anywhere.</p>
        </div>
      </div>
    </section>
  );
}
