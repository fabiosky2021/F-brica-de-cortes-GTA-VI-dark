import { useState, useRef } from 'react';
import { Sparkles, Download, Film, Loader2, Image as ImageIcon, Check } from 'lucide-react';
import type { CutRecord, FactoryDatabaseState } from '../types';
import { playPopNotificationSound } from '../utils/sound';

interface ThumbnailGeneratorProps {
  db: FactoryDatabaseState;
}

export function ThumbnailGenerator({ db }: ThumbnailGeneratorProps) {
  const [selectedCutId, setSelectedCutId] = useState(db.cuts[0]?.id ?? '');
  const [hookText, setHookText] = useState('ELES NÃO QUERIAM QUE VOCÊ VISSE ISSO!');
  const [accentColor, setAccentColor] = useState('#ff007f'); // GTA VI neon pink
  const [themeStyle, setThemeStyle] = useState<'neon_pink' | 'sunset_orange' | 'vice_cyan'>('neon_pink');
  const [generating, setGenerating] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  const activeCut = db.cuts.find((c) => c.id === selectedCutId) ?? db.cuts[0];

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  function generateGtaThumbnail() {
    setGenerating(true);
    playPopNotificationSound('success');

    setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) {
        setGenerating(false);
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setGenerating(false);
        return;
      }

      // 9:16 vertical short dimensions for high-res thumbnail export (1080x1920)
      canvas.width = 1080;
      canvas.height = 1920;

      // Background gradient (GTA 6 Vice City vibe)
      const grad = ctx.createLinearGradient(0, 0, 0, 1920);
      if (themeStyle === 'neon_pink') {
        grad.addColorStop(0, '#1a0524');
        grad.addColorStop(0.5, '#4b0082');
        grad.addColorStop(1, '#ff007f');
      } else if (themeStyle === 'sunset_orange') {
        grad.addColorStop(0, '#120404');
        grad.addColorStop(0.5, '#7a1f00');
        grad.addColorStop(1, '#ff5500');
      } else {
        grad.addColorStop(0, '#021624');
        grad.addColorStop(0.5, '#004466');
        grad.addColorStop(1, '#00ffff');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1080, 1920);

      // Decorative diagonal stripes & cyberpunk vignette
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, 1080, 1920);

      // Neon frame border
      ctx.strokeStyle = themeStyle === 'neon_pink' ? '#ff007f' : themeStyle === 'sunset_orange' ? '#ff7700' : '#00ffff';
      ctx.lineWidth = 24;
      ctx.strokeRect(20, 20, 1040, 1880);

      // GTA VI style header badge
      ctx.fillStyle = '#090B0F';
      ctx.fillRect(80, 120, 920, 100);
      ctx.strokeStyle = ctx.strokeStyle;
      ctx.lineWidth = 4;
      ctx.strokeRect(80, 120, 920, 100);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚡ GTA VI · SHORTS EXCLUSIVE', 540, 185);

      // Main Hook Text Box
      ctx.fillStyle = 'rgba(9, 11, 15, 0.85)';
      ctx.fillRect(80, 1450, 920, 320);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6;
      ctx.strokeRect(80, 1450, 920, 320);

      // Text wrapping for hook
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 64px sans-serif';
      ctx.textAlign = 'center';
      
      const words = hookText.toUpperCase().split(' ');
      let line = '';
      let y = 1540;
      const maxWidth = 840;

      for (let n = 0; n < words.length; n++) {
        const testLine = line + words[n] + ' ';
        const metrics = ctx.measureText(testLine);
        if (metrics.width > maxWidth && n > 0) {
          ctx.fillText(line, 540, y);
          line = words[n] + ' ';
          y += 75;
        } else {
          line = testLine;
        }
      }
      ctx.fillText(line, 540, y);

      // Footer brand
      ctx.fillStyle = '#94a3b8';
      ctx.font = '32px monospace';
      ctx.fillText('FÁBRICA DE CORTES GTA 6 DARK', 540, 1840);

      setPreviewDataUrl(canvas.toDataURL('image/jpeg', 0.92));
      setGenerating(false);
    }, 500);
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h2 className="text-xl font-semibold text-white flex items-center gap-2">
          <ImageIcon className="w-5 h-5 text-cyan-400" />
          <span>Gerador de Capas & Thumbnails estilo GTA VI (Neon Cyberpunk)</span>
        </h2>
        <p className="text-sm text-slate-400">
          Crie capas verticais 9:16 de alto impacto com ganchos virais para seus Shorts do YouTube.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl border border-white/10 bg-[#111620] space-y-4">
          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400 font-medium">Selecione o Corte Base</span>
            <select
              value={selectedCutId}
              onChange={(e) => setSelectedCutId(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#090B0F] border border-white/15 text-xs text-white"
            >
              {db.cuts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.durationSec.toFixed(1)}s)
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400 font-medium">Texto de Chamada / Gancho na Capa</span>
            <textarea
              rows={3}
              value={hookText}
              onChange={(e) => setHookText(e.target.value)}
              className="w-full p-3 rounded-lg bg-[#090B0F] border border-white/15 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-slate-400 font-medium">Estilo Visual Vice City</span>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setThemeStyle('neon_pink')}
                className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                  themeStyle === 'neon_pink'
                    ? 'border-pink-500 bg-pink-950/40 text-pink-300'
                    : 'border-white/10 bg-[#090B0F] text-slate-400 hover:text-white'
                }`}
              >
                Rosa Neon
              </button>
              <button
                type="button"
                onClick={() => setThemeStyle('sunset_orange')}
                className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                  themeStyle === 'sunset_orange'
                    ? 'border-orange-500 bg-orange-950/40 text-orange-300'
                    : 'border-white/10 bg-[#090B0F] text-slate-400 hover:text-white'
                }`}
              >
                Pôr do Sol
              </button>
              <button
                type="button"
                onClick={() => setThemeStyle('vice_cyan')}
                className={`py-2 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                  themeStyle === 'vice_cyan'
                    ? 'border-cyan-500 bg-cyan-950/40 text-cyan-300'
                    : 'border-white/10 bg-[#090B0F] text-slate-400 hover:text-white'
                }`}
              >
                Ciano Vice
              </button>
            </div>
          </label>

          <button
            type="button"
            disabled={generating}
            onClick={generateGtaThumbnail}
            className="w-full h-11 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/20"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>Gerar Capa Estilo GTA VI</span>
          </button>
        </div>

        {/* Preview Container */}
        <div className="p-5 rounded-xl border border-white/10 bg-[#111620] flex flex-col items-center justify-center space-y-4">
          <p className="text-xs font-semibold text-slate-400">Pré-visualização da Capa (9:16)</p>
          <div className="w-full max-w-[220px] aspect-[9/16] rounded-lg border border-white/20 bg-black overflow-hidden flex items-center justify-center shadow-2xl relative">
            {previewDataUrl ? (
              <img src={previewDataUrl} alt="Capa gerada" className="w-full h-full object-cover" />
            ) : (
              <span className="text-xs text-slate-500 text-center p-4">
                Clique em Gerar Capa Estilo GTA VI
              </span>
            )}
          </div>

          {previewDataUrl && (
            <a
              href={previewDataUrl}
              download={`gta6-short-thumb-${Date.now()}.jpg`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Baixar Capa JPG (1080x1920)</span>
            </a>
          )}
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
}
