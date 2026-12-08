import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Film,
  Hash,
  Loader2,
  Mail,
  MessageSquareReply,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UploadCloud,
  Zap,
} from 'lucide-react';
import { Download } from 'lucide-react';
import {
  acquireRadarSource,
  auditRadarSource,
  contactRadarSource,
  deleteVideo,
  registerManualRadarSource,
  replyRadarSource,
  revokeRadarSourceRights,
  runAutonomousRadarCycle,
  searchRadar,
  uploadGameplayVideo,
  verifyRadarSource,
} from '../api';
import type {
  DashboardView,
  DocumentaryProof,
  FactoryDatabaseState,
  RadarResult,
  RightsAuditStatus,
  VideoRecord,
} from '../types';
import { formatBytes, formatDateTime, formatTimecode } from '../utils/format';

interface UploadPanelProps {
  db: FactoryDatabaseState;
  onDatabaseRefresh: () => Promise<void>;
  onRunPipeline: (videoId: string, enableNarration: boolean) => Promise<void>;
  onAnalyzeOnly: (videoId: string) => Promise<void>;
  onNavigate: (view: DashboardView) => void;
  busyVideoId: string | null;
}

export function UploadPanel({
  db,
  onDatabaseRefresh,
  onRunPipeline,
  onAnalyzeOnly,
  onNavigate,
  busyVideoId,
}: UploadPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedRadarSourceId, setSelectedRadarSourceId] = useState('');
  const [licenseReference, setLicenseReference] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [enableNarration, setEnableNarration] = useState(
    () => db.settings.alwaysUseAiNarration ?? true
  );
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [radarQuery, setRadarQuery] = useState('GTA 6 gameplay trailer trends');
  const [radarBusy, setRadarBusy] = useState(false);
  const [cycleBusy, setCycleBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [replyingSourceId, setReplyingSourceId] = useState<string | null>(null);
  const [replyTextInput, setReplyTextInput] = useState('');
  const [replyChannelInput, setReplyChannelInput] = useState<'email_reply' | 'youtube_studio' | 'official_dm'>('email_reply');
  const [replyReferenceInput, setReplyReferenceInput] = useState('');
  const [radarError, setRadarError] = useState<string | null>(null);
  const [radarNotice, setRadarNotice] = useState<string | null>(null);

  // Manual source registration + documentary proof approval + rights revocation states
  const [showManualRegister, setShowManualRegister] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualChannel, setManualChannel] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  const [docApproveSourceId, setDocApproveSourceId] = useState<string | null>(null);
  const [proofType, setProofType] = useState<DocumentaryProof['proofType']>('written_contract');
  const [documentRef, setDocumentRef] = useState('');
  const [evidenceSha256, setEvidenceSha256] = useState('');
  const [recordedByInput, setRecordedByInput] = useState('');
  const [publishedByInput, setPublishedByInput] = useState('');
  const [docSummary, setDocSummary] = useState('');
  const [hasRockstarRights, setHasRockstarRights] = useState(false);

  const [revokingSourceId, setRevokingSourceId] = useState<string | null>(null);
  const [revokeReasonInput, setRevokeReasonInput] = useState('');

  const fileRef = useRef<HTMLInputElement | null>(null);
  const proofFileRef = useRef<HTMLInputElement | null>(null);

  const verifiedSources = (db.radarResults ?? []).filter(
    (item) => item.rightsAuditStatus === 'rights_verified'
  );

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMsg('Selecione um arquivo de vídeo MP4, MOV ou WebM.');
      return;
    }
    if (!selectedRadarSourceId) {
      setErrorMsg(
        'Selecione uma fonte verificada do RADAR (rights_verified com prova documental) antes do upload.'
      );
      return;
    }
    if (!authorized) {
      setErrorMsg('Confirme que o vídeo de gameplay é autorizado antes do envio.');
      return;
    }

    setUploading(true);
    setProgressPct(0);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const { video } = await uploadGameplayVideo(selectedFile, authorized, setProgressPct, {
        radarSourceId: selectedRadarSourceId,
        licenseReference: licenseReference.trim() || undefined,
      });
      await onDatabaseRefresh();
      setSelectedFile(null);
      setLicenseReference('');
      if (fileRef.current) fileRef.current.value = '';
      setSuccessMsg(
        `Vídeo "${video.originalName}" verificado via ffprobe (${video.width}x${video.height}, ${formatTimecode(video.durationSec)}). Fonte vinculada: ${selectedRadarSourceId}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro no envio do vídeo.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(videoId: string) {
    try {
      await deleteVideo(videoId);
      await onDatabaseRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao remover vídeo.');
    }
  }

  async function handleRadarSearch(e: React.FormEvent) {
    e.preventDefault();
    setRadarBusy(true);
    setRadarError(null);
    setRadarNotice(null);
    try {
      const res = await searchRadar(radarQuery.trim() || undefined);
      await onDatabaseRefresh();
      setRadarNotice(
        `RADAR concluiu busca "${res.queryUsed}": ${res.results.length} resultados no YouTube (${res.liveCount} ao vivo · ${res.skippedDuplicates} duplicado(s) ignorado(s)). Resultados encaminhados ao Hermes.`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao consultar YouTube Data API v3.'
      );
    } finally {
      setRadarBusy(false);
    }
  }

  async function handleAutonomousCycle() {
    setCycleBusy(true);
    setRadarError(null);
    setRadarNotice(null);
    try {
      const res = await runAutonomousRadarCycle({
        query: radarQuery.trim() || undefined,
        autoContactCandidates: true,
      });
      await onDatabaseRefresh();
      setRadarNotice(
        `Ciclo autônomo concluído: ${res.report.summaryText} (${res.report.sourcesAudited} auditadas, ${res.report.contactsDispatched} contatos registrados).`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao executar ciclo autônomo do radar e contato.'
      );
    } finally {
      setCycleBusy(false);
    }
  }

  async function handleAudit(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await auditRadarSource(sourceId);
      await onDatabaseRefresh();
      setRadarNotice(
        `Auditoria concluída para "${res.source.title}": Status "${res.source.rightsAuditStatus}". Parecer: ${res.evidence.evidenceNotes}`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha na auditoria de direitos da fonte.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleVerifyOpenLicense(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await verifyRadarSource(sourceId);
      await onDatabaseRefresh();
      setRadarNotice(
        `VERIFICADOR (${res.source.title}): ${res.reason}`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao validar licença aberta da fonte.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleAcquireVerified(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await acquireRadarSource(sourceId);
      await onDatabaseRefresh();
      setRadarNotice(
        res.deduplicated
          ? `Mídia de "${res.source.title}" já estava disponível no servidor (${res.video.originalName}).`
          : `AQUISIÇÃO concluída: "${res.video.originalName}" (${res.video.width}x${res.video.height}, ${formatTimecode(res.video.durationSec)}) baixado legalmente e pronto para o pipeline!`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao adquirir mídia da fonte verificada.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleContact(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await contactRadarSource(sourceId);
      await onDatabaseRefresh();
      setRadarNotice(
        `Contato registrado para ${res.source.channelTitle} (${res.contact.recipient}). Status: Aguardando resposta do criador. Anti-spam de 24h ativado.`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao gerar/enviar solicitação de contato.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleReplySubmit(sourceId: string) {
    if (!replyTextInput.trim()) return;
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await replyRadarSource(sourceId, replyTextInput.trim(), {
        replyChannel: replyChannelInput,
        replyReference: replyReferenceInput.trim(),
      });
      await onDatabaseRefresh();
      setReplyingSourceId(null);
      setReplyTextInput('');
      setReplyReferenceInput('');
      setRadarNotice(
        `Resposta de ${res.source.channelTitle} processada: Novo status "${res.source.rightsAuditStatus}". Parecer: ${res.contact.replyInterpretation || res.contact.replyNote || 'Registrado'}`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao processar resposta do criador.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleRegisterManualSource(e: React.FormEvent) {
    e.preventDefault();
    if (!manualTitle.trim() || !manualChannel.trim()) {
      setRadarError('Informe título da fonte e nome do canal/titular.');
      return;
    }
    setManualBusy(true);
    setRadarError(null);
    setRadarNotice(null);
    try {
      const res = await registerManualRadarSource({
        title: manualTitle.trim(),
        channelTitle: manualChannel.trim(),
        url: manualUrl.trim() || undefined,
      });
      await onDatabaseRefresh();
      setManualTitle('');
      setManualChannel('');
      setManualUrl('');
      setShowManualRegister(false);
      setDocApproveSourceId(res.source.id);
      setRecordedByInput(res.source.channelTitle);
      setPublishedByInput(res.source.channelTitle);
      setRadarNotice(
        `Fonte "${res.source.title}" registrada com ID ${res.source.id}. Anexe a comprovação documental SHA-256 para liberar uso comercial.`
      );
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Falha ao registrar fonte manual.');
    } finally {
      setManualBusy(false);
    }
  }

  async function handleComputeProofFileHash(file: File) {
    try {
      const buffer = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      setEvidenceSha256(hex);
      setRadarError(null);
    } catch {
      setRadarError('Não foi possível calcular o hash SHA-256 no navegador.');
    }
  }

  async function handleDocApproveSubmit(sourceId: string) {
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await auditRadarSource(sourceId, {
        decision: 'rights_verified',
        recordedBy: recordedByInput.trim() || undefined,
        publishedBy: publishedByInput.trim() || undefined,
        hasRockstarCommercialRights: hasRockstarRights,
        hasThirdPartyMusicRestrictions: false,
        declaredLicense: proofType,
        evidenceNotes: docSummary.trim(),
        documentaryProof: {
          proofType,
          documentRef: documentRef.trim(),
          evidenceSha256: evidenceSha256.trim().toLowerCase(),
          summary: docSummary.trim(),
          recordedBy: recordedByInput.trim() || undefined,
          publishedBy: publishedByInput.trim() || undefined,
          verifiedByAdmin: true,
        },
      });
      await onDatabaseRefresh();
      setDocApproveSourceId(null);
      setDocumentRef('');
      setEvidenceSha256('');
      setDocSummary('');
      setSelectedRadarSourceId(res.source.id);
      setRadarNotice(
        `Direitos verificados documentalmente para "${res.source.title}" (SHA-256 validado). Fonte selecionada para upload.`
      );
    } catch (err) {
      setRadarError(
        err instanceof Error ? err.message : 'Falha ao validar comprovação documental.'
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleRevokeSubmit(sourceId: string) {
    if (revokeReasonInput.trim().length < 8) {
      setRadarError('Informe o motivo da revogação com no mínimo 8 caracteres.');
      return;
    }
    setActionBusyId(sourceId);
    setRadarError(null);
    try {
      const res = await revokeRadarSourceRights(sourceId, revokeReasonInput.trim());
      await onDatabaseRefresh();
      if (selectedRadarSourceId === sourceId) {
        setSelectedRadarSourceId('');
      }
      setRevokingSourceId(null);
      setRevokeReasonInput('');
      setRadarNotice(`Direitos de "${res.source.channelTitle}" revogados imediatamente.`);
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Falha ao revogar direitos.');
    } finally {
      setActionBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-white">Upload de Vídeos Autorizados</h2>
        <p className="text-sm text-slate-400">
          Etapa 1: envie seu gameplay para extração de metadados reais e processamento multiagente
        </p>
      </div>

      {/* Upload Form */}
      <form
        onSubmit={handleUpload}
        className="border border-white/10 rounded-xl bg-[#111620] p-6 space-y-5"
      >
        <input
          ref={fileRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
          className="hidden"
          onChange={(e) => {
            setSelectedFile(e.target.files?.[0] ?? null);
            setErrorMsg(null);
            setSuccessMsg(null);
          }}
        />

        <div
          onClick={() => fileRef.current?.click()}
          className="border border-dashed border-white/20 hover:border-cyan-400/60 rounded-xl p-8 text-center bg-[#0B0F17] transition-colors cursor-pointer space-y-2"
        >
          <UploadCloud className="w-8 h-8 text-cyan-400 mx-auto" />
          <p className="text-sm font-medium text-white">
            {selectedFile
              ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
              : 'Clique para selecionar um vídeo de gameplay (MP4, MOV, WebM até 500 MB)'}
          </p>
          <p className="text-xs text-slate-400">
            O arquivo é inspecionado pelo ffprobe no servidor sem simulações
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Fonte Verificada do RADAR (obrigatória — status rights_verified)
            </label>
            <select
              value={selectedRadarSourceId}
              onChange={(e) => setSelectedRadarSourceId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="">
                {verifiedSources.length === 0
                  ? 'Nenhuma fonte com direitos verificados (aprove abaixo com SHA-256)'
                  : 'Selecione uma fonte verificada documentalmente...'}
              </option>
              {verifiedSources.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.channelTitle} — {src.title.slice(0, 60)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              Referência de Licença / Contrato (opcional)
            </label>
            <input
              type="text"
              value={licenseReference}
              onChange={(e) => setLicenseReference(e.target.value)}
              placeholder="Ex.: CTR-2026-001 ou URL da licença"
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>

        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={authorized}
            onChange={(e) => setAuthorized(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-cyan-500 rounded"
          />
          <span className="text-xs text-slate-300 leading-relaxed">
            Confirmo que este vídeo de gameplay corresponde à fonte verificada selecionada acima e
            possui comprovação documental válida para análise, corte vertical, legendagem e armazenamento.
          </span>
        </label>

        {uploading && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono text-cyan-400 tabular-nums">
              <span>Enviando e analisando stream...</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-950/25 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.06]">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={enableNarration}
              onChange={(e) => setEnableNarration(e.target.checked)}
              className="w-4 h-4 accent-cyan-500"
            />
            <span>
              Incluir narração por voz de IA em PT-BR (padrão anti-copyright no pipeline de 3 cortes)
            </span>
          </label>

          <button
            type="submit"
            disabled={uploading || !selectedFile || !selectedRadarSourceId}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-40 cursor-pointer"
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <UploadCloud className="w-4 h-4" />
            )}
            <span>{uploading ? 'Enviando...' : 'Enviar vídeo autorizado'}</span>
          </button>
        </div>
      </form>

      {/* Uploaded Videos Library */}
      <div className="border border-white/10 rounded-xl bg-[#111620] divide-y divide-white/[0.06]">
        <div className="p-5 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">
            Vídeos de origem ({db.videos.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('analysis')}
            className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
          >
            Ir para Central de Análise
          </button>
        </div>

        {db.videos.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Nenhum vídeo enviado ainda. Utilize o formulário acima para enviar o primeiro gameplay.
          </div>
        ) : (
          db.videos.map((v: VideoRecord) => {
            const isBusy = busyVideoId === v.id;
            return (
              <div
                key={v.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-28 h-16 rounded-lg bg-[#090B0F] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                    {v.thumbnailUrl ? (
                      <img
                        src={v.thumbnailUrl}
                        alt={v.originalName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Film className="w-5 h-5 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-white truncate">{v.originalName}</p>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      {v.width}x{v.height} · {v.fps} fps · {formatTimecode(v.durationSec)} ·{' '}
                      {v.hasAudio ? 'Com áudio' : 'Sem áudio'} · {formatBytes(v.sizeBytes)}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Enviado em {formatDateTime(v.uploadedAt)} · Status: {v.status}
                    </p>
                    {v.errorMessage && (
                      <p className="text-xs text-rose-400">{v.errorMessage}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onAnalyzeOnly(v.id)}
                    className="px-3 py-2 rounded-lg border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {isBusy ? 'Analisando...' : 'Apenas analisar'}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onRunPipeline(v.id, enableNarration)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isBusy ? 'Executando agentes...' : 'Produzir 3 cortes 9:16'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDelete(v.id)}
                    aria-label="Excluir vídeo"
                    className="p-2 rounded-lg border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-500/30 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* RADAR & AUDITORIA DE DIREITOS — Descoberta e Licenciamento Autônomo */}
      <div className="border border-white/10 rounded-xl bg-[#111620] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-white inline-flex items-center gap-2">
              <Radar className="w-4 h-4 text-cyan-400" />
              <span>RADAR AUTÔNOMO, VERIFICADOR & AQUISIÇÃO LEGAL</span>
            </h3>
            <p className="text-xs text-slate-400">
              Monitoramento contínuo exclusivo de GTA 6, Marvel's Wolverine, Death Stranding 2,
              Phantom Blade Zero e Street Fighter (Live-Action) para captura de tendências e picos
              de audiência. Títulos antigos ou fora da lista são bloqueados automaticamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowManualRegister((prev) => !prev)}
              className="h-9 px-3 rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              <span>{showManualRegister ? 'Fechar Cadastro' : 'Registrar Fonte Própria/Licenciada'}</span>
            </button>

            <button
              type="submit"
              disabled={cycleBusy || radarBusy}
              onClick={handleAutonomousCycle}
              className="h-9 px-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer shadow-sm"
            >
              {cycleBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>{cycleBusy ? 'Executando Ciclo...' : 'Ciclo Autônomo Completo'}</span>
            </button>
          </div>
        </div>

        {showManualRegister && (
          <form
            onSubmit={handleRegisterManualSource}
            className="p-4 rounded-lg border border-cyan-500/30 bg-[#0B0F17] space-y-3"
          >
            <p className="text-xs font-semibold text-cyan-200">
              Registrar nova fonte para auditoria documental (inicia em pending_review)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Título do gameplay ou projeto"
                className="h-9 px-3 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <input
                type="text"
                value={manualChannel}
                onChange={(e) => setManualChannel(e.target.value)}
                placeholder="Nome do canal ou titular"
                className="h-9 px-3 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <input
                type="text"
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
                placeholder="URL do canal/vídeo (https://...)"
                className="h-9 px-3 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualRegister(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={manualBusy}
                className="px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {manualBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>Cadastrar Fonte</span>
              </button>
            </div>
          </form>
        )}

        <form onSubmit={handleRadarSearch} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={radarQuery}
            onChange={(e) => setRadarQuery(e.target.value)}
            placeholder="Ex.: GTA 6, Marvel's Wolverine, Death Stranding 2, Phantom Blade Zero, Street Fighter live-action"
            className="flex-1 h-10 px-3.5 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={radarBusy || cycleBusy}
            className="h-10 px-4 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {radarBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>{radarBusy ? 'Pesquisando...' : 'Pesquisar Fontes'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono text-slate-500 mr-1">Alvos monitorados:</span>
          {[
            { label: 'GTA 6', query: 'GTA 6 trailer gameplay' },
            { label: "Marvel's Wolverine", query: "Marvel's Wolverine gameplay trailer" },
            { label: 'Death Stranding 2', query: 'Death Stranding 2 gameplay trailer' },
            { label: 'Phantom Blade Zero', query: 'Phantom Blade Zero gameplay combat' },
            { label: 'Street Fighter Live-Action', query: 'Street Fighter live action movie trailer' },
          ].map((target) => {
            const active = radarQuery.toLowerCase().includes(target.label.toLowerCase().split(' ')[0]);
            return (
              <button
                key={target.label}
                type="button"
                onClick={() => setRadarQuery(target.query)}
                className={`px-2.5 py-1 rounded border text-[11px] font-mono transition-colors cursor-pointer ${
                  active
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/10 bg-[#090B0F] text-slate-300 hover:border-white/25 hover:text-white'
                }`}
              >
                {target.label}
              </button>
            );
          })}
        </div>

        {radarError && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/30 text-xs text-rose-300">
            {radarError}
          </div>
        )}

        {radarNotice && (
          <div className="p-3 rounded-lg border border-cyan-500/30 bg-cyan-950/25 text-xs text-cyan-200">
            {radarNotice}
          </div>
        )}

        {db.radarResults && db.radarResults.length > 0 ? (
          <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg bg-[#0B0F17]">
            {db.radarResults.map((item: RadarResult) => {
              const auditStatus: RightsAuditStatus = item.rightsAuditStatus || 'pending_review';
              const isActionBusy = actionBusyId === item.id;
              const isReplying = replyingSourceId === item.id;
              const isExpanded = expandedSourceId === item.id;
              const hasRecentContact =
                item.contactRecord?.sentAt &&
                Date.now() - new Date(item.contactRecord.sentAt).getTime() < 24 * 60 * 60 * 1000;

              let badgeColor = 'border-slate-500/40 bg-slate-800/60 text-slate-300';
              let badgeText = 'PENDENTE DE AUDITORIA';
              if (auditStatus === 'rights_verified') {
                badgeColor = 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300';
                badgeText = 'DIREITOS VERIFICADOS';
              } else if (auditStatus === 'permission_received') {
                badgeColor = 'border-teal-500/40 bg-teal-950/40 text-teal-300';
                badgeText = 'AUTORIZAÇÃO CONCEDIDA';
              } else if (auditStatus === 'permission_requested') {
                badgeColor = 'border-cyan-500/40 bg-cyan-950/40 text-cyan-300';
                badgeText = 'CONTATO ENVIADO';
              } else if (auditStatus === 'permission_required') {
                badgeColor = 'border-amber-500/40 bg-amber-950/40 text-amber-300';
                badgeText = 'AUTORIZAÇÃO NECESSÁRIA';
              } else if (auditStatus === 'rejected') {
                badgeColor = 'border-rose-500/40 bg-rose-950/40 text-rose-300';
                badgeText = 'USO REJEITADO';
              }

              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-24 h-14 rounded object-cover border border-white/10 shrink-0 bg-[#090B0F]"
                        />
                      ) : (
                        <div className="w-24 h-14 rounded border border-white/10 bg-[#090B0F] flex items-center justify-center shrink-0">
                          <Film className="w-4 h-4 text-slate-600" />
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.isLive && (
                            <span className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-950/40 text-[10px] font-mono font-semibold text-rose-300 shrink-0">
                              AO VIVO
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${badgeColor}`}
                          >
                            {badgeText}
                          </span>
                          {item.sourceProvider && (
                            <span className="px-1.5 py-0.5 rounded border border-white/15 bg-white/5 text-[10px] font-mono text-slate-300">
                              {item.sourceProvider === 'archive_org'
                                ? 'Archive.org'
                                : item.sourceProvider === 'wikimedia_commons'
                                  ? 'Wikimedia'
                                  : item.sourceProvider === 'youtube'
                                    ? 'YouTube'
                                    : 'Manual'}
                            </span>
                          )}
                          {item.licenseShortName && (
                            <span className="px-1.5 py-0.5 rounded border border-cyan-500/30 bg-cyan-950/30 text-[10px] font-mono text-cyan-200">
                              {item.licenseShortName}
                            </span>
                          )}
                          {item.acquisitionStatus === 'acquired' && (
                            <span className="px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-950/30 text-[10px] font-mono text-emerald-300">
                              ADQUIRIDO
                            </span>
                          )}
                          {typeof item.commercialViabilityScore === 'number' && (
                            <span className="px-1.5 py-0.5 rounded border border-purple-500/30 bg-purple-950/30 text-[10px] font-mono text-purple-300">
                              Viabilidade: {item.commercialViabilityScore}/100
                            </span>
                          )}
                        </div>

                        <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {item.monitoredFranchise ? (
                            <>
                              <strong className="text-cyan-300">{item.monitoredFranchise}</strong> ·{' '}
                            </>
                          ) : null}
                          {typeof item.trendMomentumScore === 'number' ? (
                            <>Tendência {item.trendMomentumScore}/100 · </>
                          ) : null}
                          Canal: <strong className="text-slate-200">{item.channelTitle}</strong> · Duração: {item.durationText} · {formatDateTime(item.publishedAt)}
                        </p>
                        <p className="text-[11px] text-amber-300/90">{item.accessNotice}</p>
                        {item.acquisitionError && (
                          <p className="text-[11px] text-rose-300 font-mono">
                            Erro na aquisição: {item.acquisitionError}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0 self-start md:self-center">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 bg-white/5 text-[11px] text-slate-300 hover:bg-white/10 whitespace-nowrap cursor-pointer"
                      >
                        <span>
                          {item.sourceProvider === 'archive_org'
                            ? 'Archive.org'
                            : item.sourceProvider === 'wikimedia_commons'
                              ? 'Wikimedia'
                              : 'YouTube'}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>

                      {(item.sourceProvider === 'archive_org' ||
                        item.sourceProvider === 'wikimedia_commons') && (
                        <button
                          type="button"
                          disabled={isActionBusy}
                          onClick={() => handleVerifyOpenLicense(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-[11px] text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>Verificar Licença</span>
                        </button>
                      )}

                      {auditStatus === 'rights_verified' &&
                        item.directMediaUrl &&
                        item.acquisitionStatus !== 'acquired' && (
                          <button
                            type="button"
                            disabled={isActionBusy}
                            onClick={() => handleAcquireVerified(item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-[11px] text-emerald-200 hover:bg-emerald-500/25 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {isActionBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>Adquirir Legalmente</span>
                          </button>
                        )}

                      <button
                        type="button"
                        disabled={isActionBusy}
                        onClick={() => handleAudit(item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 hover:bg-amber-500/20 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {isActionBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3 h-3" />
                        )}
                        <span>Auditar Direitos</span>
                      </button>

                      <button
                        type="button"
                        disabled={isActionBusy || Boolean(hasRecentContact && auditStatus === 'permission_requested')}
                        onClick={() => handleContact(item.id)}
                        title={hasRecentContact ? 'Contato recente já enviado nas últimas 24h (Anti-Spam ativo)' : 'Solicitar autorização por escrito'}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-[11px] text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap cursor-pointer disabled:opacity-40"
                      >
                        <Mail className="w-3 h-3" />
                        <span>Contatar Criador</span>
                      </button>

                      <button
                        type="button"
                        disabled={item.contactRecord?.status !== 'sent'}
                        onClick={() => {
                          setReplyingSourceId(isReplying ? null : item.id);
                          setReplyTextInput('');
                        }}
                        title={
                          item.contactRecord?.status === 'sent'
                            ? 'Registrar resposta oficial recebida'
                            : 'Disponível apenas após envio efetivo da solicitação (status sent)'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-500/30 bg-teal-500/10 text-[11px] text-teal-200 hover:bg-teal-500/20 whitespace-nowrap cursor-pointer disabled:opacity-40"
                      >
                        <MessageSquareReply className="w-3 h-3" />
                        <span>{isReplying ? 'Fechar' : 'Registrar Resposta'}</span>
                      </button>

                      {auditStatus !== 'rights_verified' ? (
                        <button
                          type="button"
                          onClick={() => {
                            const opening = docApproveSourceId !== item.id;
                            setDocApproveSourceId(opening ? item.id : null);
                            if (opening) {
                              setRecordedByInput(item.channelTitle);
                              setPublishedByInput(item.channelTitle);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-200 hover:bg-emerald-500/20 whitespace-nowrap cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>{docApproveSourceId === item.id ? 'Fechar Prova' : 'Prova Documental'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokingSourceId(revokingSourceId === item.id ? null : item.id);
                            setRevokeReasonInput('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-200 hover:bg-rose-500/20 whitespace-nowrap cursor-pointer"
                        >
                          <ShieldOff className="w-3 h-3" />
                          <span>Revogar</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setExpandedSourceId(isExpanded ? null : item.id)}
                        className="p-1.5 rounded-lg border border-white/10 text-slate-400 hover:text-white cursor-pointer"
                        title="Ver detalhes de auditoria e evidências"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Documentary Proof Approval Panel */}
                  {docApproveSourceId === item.id && (
                    <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-950/15 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-emerald-200">
                          Aprovar direitos com comprovação documental + SHA-256 ({item.channelTitle})
                        </p>
                        <div>
                          <input
                            ref={proofFileRef}
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleComputeProofFileHash(file);
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => proofFileRef.current?.click()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                          >
                            <Hash className="w-3 h-3" />
                            <span>Calcular SHA-256 de arquivo local</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={proofType}
                          onChange={(e) => setProofType(e.target.value as DocumentaryProof['proofType'])}
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white focus:outline-none focus:border-emerald-400"
                        >
                          <option value="written_contract">Contrato Escrito (written_contract)</option>
                          <option value="signed_license">Licença Assinada (signed_license)</option>
                          <option value="verified_email_thread">Thread de E-mail (verified_email_thread)</option>
                          <option value="platform_dm_export">DM Oficial (platform_dm_export)</option>
                        </select>
                        <input
                          type="text"
                          value={documentRef}
                          onChange={(e) => setDocumentRef(e.target.value)}
                          placeholder="Ref. estruturada (ex.: CTR-2026-001 ou https://...)"
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                        />
                        <input
                          type="text"
                          value={evidenceSha256}
                          onChange={(e) => setEvidenceSha256(e.target.value)}
                          placeholder="Hash SHA-256 do documento (64 hex)"
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={recordedByInput}
                          onChange={(e) => setRecordedByInput(e.target.value)}
                          placeholder="Quem gravou o gameplay (recordedBy)"
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                        />
                        <input
                          type="text"
                          value={publishedByInput}
                          onChange={(e) => setPublishedByInput(e.target.value)}
                          placeholder="Quem publicou / titular (publishedBy)"
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                        />
                      </div>

                      <input
                        type="text"
                        value={docSummary}
                        onChange={(e) => setDocSummary(e.target.value)}
                        placeholder="Resumo objetivo da licença e escopo comercial autorizado (mínimo 15 caracteres)"
                        className="w-full h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={hasRockstarRights}
                            onChange={(e) => setHasRockstarRights(e.target.checked)}
                            className="w-3.5 h-3.5 accent-emerald-500"
                          />
                          <span>Possui permissão comercial aplicável do detentor dos direitos</span>
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDocApproveSourceId(null)}
                            className="px-2.5 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={isActionBusy}
                            onClick={() => handleDocApproveSubmit(item.id)}
                            className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            {isActionBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
                            <span>Validar & Conceder rights_verified</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Rights Revocation Panel */}
                  {revokingSourceId === item.id && (
                    <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-950/20 space-y-2">
                      <p className="text-[11px] text-rose-200 font-medium">
                        Revogar imediatamente autorização de uso ({item.channelTitle}):
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={revokeReasonInput}
                          onChange={(e) => setRevokeReasonInput(e.target.value)}
                          placeholder="Motivo da revogação (mínimo 8 caracteres)"
                          className="flex-1 h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-400"
                        />
                        <button
                          type="button"
                          onClick={() => setRevokingSourceId(null)}
                          className="px-2.5 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isActionBusy}
                          onClick={() => handleRevokeSubmit(item.id)}
                          className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Confirmar Revogação
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline Reply Form */}
                  {isReplying && (
                    <div className="p-3 rounded-lg border border-teal-500/30 bg-teal-950/20 space-y-2">
                      <p className="text-[11px] text-teal-200 font-medium">
                        Registrar resposta recebida do criador ({item.channelTitle}):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={replyChannelInput}
                          onChange={(e) =>
                            setReplyChannelInput(
                              e.target.value as 'email_reply' | 'youtube_studio' | 'official_dm'
                            )
                          }
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white focus:outline-none focus:border-teal-400"
                        >
                          <option value="email_reply">E-mail oficial (Reply)</option>
                          <option value="youtube_studio">YouTube Studio / Comentário</option>
                          <option value="official_dm">DM Oficial do Canal</option>
                        </select>
                        <input
                          type="text"
                          value={replyReferenceInput}
                          onChange={(e) => setReplyReferenceInput(e.target.value)}
                          placeholder="Referência/ID da prova (ex.: <msg@dominio.com> ou https://)"
                          className="h-8 px-2.5 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={replyTextInput}
                        onChange={(e) => setReplyTextInput(e.target.value)}
                        placeholder="Ex.: 'Olá! Autorizamos o uso das cenas no Shorts de vocês com os devidos créditos ao nosso canal.'"
                        className="w-full p-2 rounded bg-[#090B0F] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setReplyingSourceId(null)}
                          className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-white cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={!replyTextInput.trim() || isActionBusy}
                          onClick={() => handleReplySubmit(item.id)}
                          className="px-3 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {isActionBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                          <span>Interpretar & Atualizar Licença (IA)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Expanded Evidence & History Details */}
                  {isExpanded && (
                    <div className="p-3.5 rounded-lg border border-white/10 bg-[#090B0F] text-xs space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-300">
                        <div>
                          <strong className="text-white block mb-0.5">Auditoria de Direitos (CONTATO + RADAR):</strong>
                          <p className="text-[11px] text-slate-400">
                            {item.auditEvidence?.[0]?.evidenceNotes || 'Auditoria automática pendente.'}
                          </p>
                          {item.auditEvidence?.[0]?.documentaryProof && (
                            <p className="text-[10px] font-mono text-emerald-300 mt-1">
                              Doc: {item.auditEvidence[0].documentaryProof.documentRef} | SHA-256:{' '}
                              {item.auditEvidence[0].documentaryProof.evidenceSha256?.slice(0, 16)}...
                            </p>
                          )}
                          {item.auditEvidence?.[0]?.revokedAt && (
                            <p className="text-[10px] font-mono text-rose-300 mt-1">
                              Revogado em {formatDateTime(item.auditEvidence[0].revokedAt)}:{' '}
                              {item.auditEvidence[0].revocationReason}
                            </p>
                          )}
                        </div>
                        <div>
                          <strong className="text-white block mb-0.5">Gravação / Publicação / Licença:</strong>
                          <p className="text-[11px] text-slate-400">
                            Gravado por: {item.auditEvidence?.[0]?.recordedBy || item.channelTitle} · Publicado por:{' '}
                            {item.auditEvidence?.[0]?.publishedBy || item.channelTitle} (Licença:{' '}
                            {item.auditEvidence?.[0]?.declaredLicense || 'Não declarada / YouTube Standard'})
                          </p>
                        </div>
                      </div>

                      {item.contactRecord && (
                        <div className="border-t border-white/10 pt-2.5 space-y-1.5">
                          <strong className="text-white block text-[11px]">Histórico de Contato com o Criador:</strong>
                          <p className="text-[11px] text-slate-300 font-mono">
                            Destinatário: {item.contactRecord.recipient} | Enviado em: {formatDateTime(item.contactRecord.sentAt)} | Status: {item.contactRecord.status}
                          </p>
                          <div className="p-2 rounded bg-black/40 border border-white/5 font-mono text-[10px] text-slate-300 whitespace-pre-wrap max-h-32 overflow-y-auto">
                            {item.contactRecord.message}
                          </div>
                          {item.contactRecord.replyReceivedAt && (
                            <div className="p-2 rounded bg-teal-950/30 border border-teal-500/20 text-[11px] text-teal-200">
                              <strong>Resposta do Criador ({formatDateTime(item.contactRecord.replyReceivedAt)}):</strong>
                              <p className="italic mt-0.5">"{item.contactRecord.rawReplyText}"</p>
                              <p className="mt-1 font-semibold">Parecer: {item.contactRecord.replyInterpretation || item.contactRecord.replyNote}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Nenhum item salvo pelo RADAR ainda. Execute uma pesquisa acima ou clique em "Ciclo Autônomo Completo".
          </p>
        )}
      </div>
    </div>
  );
}
