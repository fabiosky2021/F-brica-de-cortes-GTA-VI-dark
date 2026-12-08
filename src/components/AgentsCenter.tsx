import { useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  approveAgentUpgrade,
  createAgent,
  proposeAgentUpgrade,
  testAgentUpgrade,
} from '../api';
import type { AgentProfile, FactoryDatabaseState } from '../types';
import { formatDateTime } from '../utils/format';

interface AgentsCenterProps {
  db: FactoryDatabaseState;
  onDatabaseUpdate: (db: FactoryDatabaseState) => void;
}

export function AgentsCenter({ db, onDatabaseUpdate }: AgentsCenterProps) {
  const [selectedId, setSelectedId] = useState<string>(db.agents[0]?.id ?? 'HERMES');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newObjective, setNewObjective] = useState('');
  const [testScenario, setTestScenario] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedAgent: AgentProfile | undefined =
    db.agents.find((a) => a.id === selectedId) ?? db.agents[0];

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('create');
    setErrorMsg(null);
    try {
      const res = await createAgent({
        name: newName,
        role: newRole,
        objective: newObjective,
      });
      onDatabaseUpdate(res.db);
      setSelectedId(res.agent.id);
      setNewName('');
      setNewRole('');
      setNewObjective('');
      setShowCreateForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar agente.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleProposeUpgrade(agentId: string) {
    setBusyAction(`propose-${agentId}`);
    setErrorMsg(null);
    try {
      const res = await proposeAgentUpgrade(agentId);
      onDatabaseUpdate(res.db);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao propor melhoria.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunIsolatedTest(agentId: string) {
    setBusyAction(`test-${agentId}`);
    setErrorMsg(null);
    try {
      const res = await testAgentUpgrade(agentId, testScenario || undefined);
      onDatabaseUpdate(res.db);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao testar melhoria isolada.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproval(agentId: string, approve: boolean) {
    setBusyAction(`approve-${agentId}`);
    setErrorMsg(null);
    try {
      const res = await approveAgentUpgrade(agentId, approve);
      onDatabaseUpdate(res.db);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar aprovação.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Central de Agentes</h2>
          <p className="text-sm text-slate-400">
            Supervisão da equipe multiagente, memória compartilhada e melhorias com aprovação humana
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Criar novo agente (Athena)</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreateAgent}
          className="p-5 rounded-xl border border-cyan-500/30 bg-[#111620] space-y-4"
        >
          <h3 className="text-sm font-semibold text-white">
            Novo agente autônomo com contexto compartilhado
          </h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="text-xs text-slate-400">Identificador do agente</span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex: THUMBNAIL_DESIGNER"
                className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white"
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="text-xs text-slate-400">Função no estúdio</span>
              <input
                type="text"
                required
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                placeholder="Ex: Especialista em ganchos e retenção"
                className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white"
              />
            </label>
          </div>
          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400">Objetivo e diretriz</span>
            <textarea
              required
              rows={2}
              value={newObjective}
              onChange={(e) => setNewObjective(e.target.value)}
              placeholder="Descreva o que este agente deve executar usando a memória compartilhada do estúdio..."
              className="w-full p-3 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white"
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-2 rounded-lg border border-white/15 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busyAction === 'create'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
            >
              {busyAction === 'create' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Gerar instruções e ativar</span>
            </button>
          </div>
        </form>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Agent Roster */}
        <div className="lg:col-span-5 border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
          {db.agents.map((agent, index) => {
            const isSelected = agent.id === selectedAgent?.id;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => setSelectedId(agent.id)}
                className={`w-full text-left p-4 transition-colors cursor-pointer ${
                  isSelected ? 'bg-cyan-500/10' : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] font-mono text-cyan-400 shrink-0">
                      #{String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="text-sm font-semibold text-white truncate">{agent.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                        agent.status === 'active'
                          ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                          : agent.status === 'error'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : agent.status === 'testing'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-white/5 text-slate-400 border-white/10'
                      }`}
                    >
                      {agent.status}
                    </span>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">
                      v{agent.version} · {agent.metrics.tasksCompleted} exec
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-400 mt-1">{agent.role}</p>
                {agent.stagingUpgrade && (
                  <p className="text-[11px] text-amber-400 mt-1.5">
                    Melhoria v{agent.stagingUpgrade.proposedVersion} aguardando validação
                  </p>
                )}
              </button>
            );
          })}
        </div>

        {/* Agent Inspector & Sandbox Upgrade */}
        {selectedAgent && (
          <div className="lg:col-span-7 space-y-6">
            <div className="border border-white/10 rounded-xl bg-[#111620] p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="text-lg font-semibold text-white">{selectedAgent.name}</h3>
                    <span className="text-xs font-mono text-cyan-400">
                      v{selectedAgent.version} · {selectedAgent.model}
                    </span>
                  </div>
                  <p className="text-sm text-slate-300 mt-1">{selectedAgent.description}</p>
                </div>

                <button
                  type="button"
                  disabled={busyAction === `propose-${selectedAgent.id}`}
                  onClick={() => handleProposeUpgrade(selectedAgent.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {busyAction === `propose-${selectedAgent.id}` ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wrench className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                  <span>Preparar melhoria (Athena)</span>
                </button>
              </div>

              <div className="grid grid-cols-3 border border-white/10 rounded-lg divide-x divide-white/10 bg-[#0B0F17]">
                <div className="p-3">
                  <p className="text-[11px] text-slate-400">Concluídas</p>
                  <p className="text-base font-mono font-semibold text-white tabular-nums">
                    {selectedAgent.metrics.tasksCompleted}
                  </p>
                </div>
                <div className="p-3">
                  <p className="text-[11px] text-slate-400">Falhas</p>
                  <p className="text-base font-mono font-semibold text-rose-400 tabular-nums">
                    {selectedAgent.metrics.tasksFailed}
                  </p>
                </div>
                <div className="p-3">
                  <p className="text-[11px] text-slate-400">Latência média</p>
                  <p className="text-base font-mono font-semibold text-slate-200 tabular-nums">
                    {selectedAgent.metrics.avgLatencyMs} ms
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-400">
                  Instrução ativa em produção
                </p>
                <div className="p-3.5 rounded-lg bg-[#090B0F] border border-white/10 text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {selectedAgent.systemInstruction}
                </div>
              </div>

              {/* Staging Upgrade Sandbox */}
              {selectedAgent.stagingUpgrade && (
                <div className="p-4 rounded-xl border border-amber-500/35 bg-amber-950/15 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        Versão candidata v{selectedAgent.stagingUpgrade.proposedVersion} em Sandbox
                      </span>
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      Produção intacta
                    </span>
                  </div>

                  <p className="text-xs text-slate-300">
                    {selectedAgent.stagingUpgrade.rationale}
                  </p>

                  <div className="p-3 rounded-lg bg-[#090B0F] border border-white/10 text-xs text-slate-200 whitespace-pre-wrap">
                    {selectedAgent.stagingUpgrade.proposedInstruction}
                  </div>

                  <div className="space-y-2">
                    <input
                      type="text"
                      value={testScenario}
                      onChange={(e) => setTestScenario(e.target.value)}
                      placeholder="Cenário opcional para teste isolado (ou deixe em branco para padrão)..."
                      className="w-full h-9 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction === `test-${selectedAgent.id}`}
                        onClick={() => handleRunIsolatedTest(selectedAgent.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer"
                      >
                        {busyAction === `test-${selectedAgent.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FlaskConical className="w-3.5 h-3.5" />
                        )}
                        <span>Executar teste isolado</span>
                      </button>

                      <button
                        type="button"
                        disabled={
                          busyAction === `approve-${selectedAgent.id}` ||
                          selectedAgent.stagingUpgrade.testResult?.passed !== true
                        }
                        title={
                          selectedAgent.stagingUpgrade.testResult?.passed !== true
                            ? 'Execute e aprove o teste isolado no Sandbox antes de promover para produção.'
                            : 'Promover versão aprovada no Sandbox para produção'
                        }
                        onClick={() => handleApproval(selectedAgent.id, true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aprovar para produção</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyAction === `approve-${selectedAgent.id}`}
                        onClick={() => handleApproval(selectedAgent.id, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 text-xs text-slate-300 hover:bg-white/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Descartar</span>
                      </button>
                    </div>
                  </div>

                  {selectedAgent.stagingUpgrade.testResult && (
                    <div className="p-3 rounded-lg bg-[#090B0F] border border-white/10 space-y-2 text-xs">
                      <p className="font-medium text-cyan-400">
                        Resultado do Teste Isolado ({selectedAgent.stagingUpgrade.testResult.passed ? 'Aprovado no Sandbox' : 'Atenção'}):
                      </p>
                      <p className="text-slate-300">
                        {selectedAgent.stagingUpgrade.testResult.notes}
                      </p>
                      <div className="grid sm:grid-cols-2 gap-3 pt-1">
                        <div className="p-2.5 rounded border border-white/10 bg-white/[0.02]">
                          <p className="text-[11px] text-slate-400 mb-1">
                            v{selectedAgent.version} (Atual)
                          </p>
                          <p className="text-slate-300 whitespace-pre-wrap">
                            {selectedAgent.stagingUpgrade.testResult.v1Output}
                          </p>
                        </div>
                        <div className="p-2.5 rounded border border-cyan-500/25 bg-cyan-950/15">
                          <p className="text-[11px] text-cyan-300 mb-1">
                            v{selectedAgent.stagingUpgrade.proposedVersion} (Candidata)
                          </p>
                          <p className="text-slate-200 whitespace-pre-wrap">
                            {selectedAgent.stagingUpgrade.testResult.v2Output}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Working Memory */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-400">
                  Memória de trabalho recente ({selectedAgent.workingMemory.length})
                </p>
                {selectedAgent.workingMemory.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhuma entrada registrada na memória deste agente ainda.
                  </p>
                ) : (
                  <div className="border border-white/10 rounded-lg divide-y divide-white/[0.06] bg-[#090B0F] max-h-56 overflow-y-auto">
                    {selectedAgent.workingMemory.map((mem) => (
                      <div key={mem.id} className="p-3 text-xs space-y-1">
                        <div className="flex justify-between text-[11px] font-mono text-slate-500">
                          <span>{mem.taskId}</span>
                          <span className="tabular-nums">{formatDateTime(mem.timestamp)}</span>
                        </div>
                        <p className="text-slate-300">{mem.summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
