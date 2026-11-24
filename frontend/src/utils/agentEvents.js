/* SMARAN Code's streamed events, folded into what the page shows.
 * Kept apart from AgentSteps.jsx so it can be tested without a DOM. */

export function summarize(name, args = {}) {
  switch (name) {
    case 'read_file': return `Read ${args.path || ''}${args.start_line ? ` (L${args.start_line}-${args.end_line || 'end'})` : ''}`;
    case 'write_file': return `Write ${args.path || ''}`;
    case 'edit_file': return `Edit ${args.path || ''}`;
    case 'multi_edit': return `Multi-edit ${args.path || ''}`;
    case 'create_folder': return `Create folder ${args.path || ''}`;
    case 'run_command': return `Run ${args.command || ''}`;
    case 'run_python': return 'Run Python verification script';
    case 'git': return `git ${args.subcommand || ''}`;
    case 'search': return `Search for "${args.query || ''}"`;
    case 'list_files': return `List ${args.path || 'the folder'}`;
    case 'repo_map': return `Map symbols ${args.path || 'in project'}`;
    case 'glob_files': return `Find files "${args.pattern || '*'}"`;
    case 'grep_regex': return `Regex search /${args.pattern || ''}/`;
    case 'diagnostics': return `Run diagnostics ${args.path || 'on workspace'}`;
    case 'update_todo': return 'Update engineering checklist';
    case 'scaffold_project': return `Scaffold ${args.template || 'project'}${args.name ? ` (${args.name})` : ''}`;
    case 'verify_app': return `Verify app ${args.url || args.test_command || ''}`.trim();
    case 'delegate_subagent': return `Subagent (${args.role || 'coder'}): ${String(args.instruction || '').slice(0, 60)}`;
    case 'parallel_subagents': return 'Run parallel specialist subagents';
    case 'start_process': return `Start process ${args.command || ''}`.trim();
    case 'read_process': return `Read process #${args.process_id || ''}`;
    case 'stop_process': return `Stop process #${args.process_id || ''}`;
    case 'snapshot': return 'Save a checkpoint';
    case 'restore_snapshot': return `Restore checkpoint ${args.snapshot_id || ''}`;
    case 'architect_plan': return args.model ? `Architect Plan (${args.model})` : 'Architect Plan';
    case 'planner_handback': return `Planner Hand-Back (Attempt #${args.attempt || 1})`;
    case 'security_audit': return args.passed === false
      ? `Security Audit (${args.count || 1} critical finding${Number(args.count) === 1 ? '' : 's'})`
      : 'Security Audit (Passed)';
    default: return name.replace(/_/g, ' ');
  }
}

/** Fold metadata events (todos, live steering, compaction, architect plan, security) for UI & testing. */
export function applyAgentMetaEvent(meta = {}, event = {}) {
  const next = { ...meta };
  if (event.type === 'todo' && Array.isArray(event.todos)) {
    next.todos = event.todos;
  } else if (event.type === 'steered' && Array.isArray(event.notes)) {
    next.steeredNotes = [...(next.steeredNotes || []), ...event.notes];
  } else if (event.type === 'compacted' && Number(event.saved_chars) > 0) {
    next.compactedChars = (next.compactedChars || 0) + Number(event.saved_chars);
  } else if (event.type === 'plan' && event.plan) {
    next.architectPlan = event.plan;
  } else if (event.type === 'replan' && event.plan) {
    next.replans = [...(next.replans || []), { attempt: event.attempt || 1, plan: event.plan }];
  } else if (event.type === 'security_review') {
    next.securityReview = { passed: Boolean(event.passed), findings: event.findings || [] };
  }
  return next;
}

/** Fold one streamed agent event into the step list. Pure, for testing. */
export function applyAgentEvent(steps, event) {
  const list = steps.slice();
  const at = (step) => list.findIndex((s) => s.step === step);
  if (event.type === 'tool_call') {
    list.push({ step: event.step, name: event.name, arguments: event.arguments || {}, result: null, status: 'running' });
  } else if (event.type === 'approval_needed') {
    const i = at(event.step);
    if (i >= 0) list[i] = { ...list[i], status: 'waiting', reason: event.reason || '' };
  } else if (event.type === 'approval') {
    const i = at(event.step);
    if (i >= 0) {
      list[i] = {
        ...list[i],
        status: event.approved ? 'running' : 'declined',
        reason: event.reason || list[i].reason || '',
        refused: Boolean(event.reason && !event.approved),
        note: event.note || list[i].note || '',
      };
    }
  } else if (event.type === 'tool_result') {
    const i = at(event.step);
    if (i >= 0) list[i] = { ...list[i], result: event.result, status: list[i].status === 'declined' ? 'declined' : 'done' };
  } else if (event.type === 'plan' && event.plan) {
    list.push({ step: `plan-${list.length + 1}`, name: 'architect_plan', arguments: { model: event.model || '' }, result: event.plan, status: 'done' });
  } else if (event.type === 'replan' && event.plan) {
    list.push({ step: `replan-${event.attempt || list.length + 1}`, name: 'planner_handback', arguments: { attempt: event.attempt || 1, model: event.model || '' }, result: event.plan, status: 'done' });
  } else if (event.type === 'security_review') {
    const findings = Array.isArray(event.findings) ? event.findings : [];
    const passed = Boolean(event.passed);
    const body = findings.length
      ? findings.map((f) => `- ${f.file || 'file'}:${f.line || '?'} [${f.severity || 'high'} · ${f.rule || 'rule'}]: ${f.explanation || ''}`).join('\n')
      : 'Static security scan passed with 0 critical or high findings.';
    list.push({
      step: `security-${list.length + 1}`,
      name: 'security_audit',
      arguments: { passed, count: findings.length },
      result: body,
      status: passed ? 'done' : 'declined',
      reason: passed ? '' : 'Critical security findings detected — awaiting fix before finish.',
    });
  }
  return list;
}
