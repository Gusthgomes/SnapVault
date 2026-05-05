import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  Camera,
  Trash2,
  Pencil,
  Copy,
  Search,
  Image,
  Keyboard,
} from "lucide-react";
import {
  getScreenshots,
  deleteScreenshot,
  Screenshot,
} from "../lib/db";

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSize(w: number, h: number): string {
  return `${w} × ${h}`;
}

export default function Gallery() {
  const navigate = useNavigate();
  const [screenshots, setScreenshots] = useState<Screenshot[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [copySuccess, setCopySuccess] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await getScreenshots();
      setScreenshots(data);
    } catch (e) {
      console.error("Erro ao carregar prints:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = screenshots.filter((s) => {
    if (!search) return true;
    return (
      s.name?.toLowerCase().includes(search.toLowerCase()) ||
      s.created_at.includes(search)
    );
  });

  async function handleDelete(s: Screenshot) {
    if (!confirm(`Remover "${s.name ?? "sem nome"}"?`)) return;
    setDeleting(s.id);
    try {
      await invoke("delete_screenshot_file", { filePath: s.file_path });
      await deleteScreenshot(s.id);
      setScreenshots((prev) => prev.filter((x) => x.id !== s.id));
      if (selectedId === s.id) setSelectedId(null);
    } catch (e) {
      console.error("Erro ao deletar:", e);
      alert("Não foi possível remover o print.");
    } finally {
      setDeleting(null);
    }
  }

  async function handleCopy(s: Screenshot) {
    try {
      await invoke("copy_screenshot_to_clipboard", { filePath: s.file_path });
      setCopySuccess(s.id);
      setTimeout(() => setCopySuccess(null), 2000);
    } catch (e) {
      console.error("Clipboard indisponível:", e);
    }
  }

  const selected = screenshots.find((s) => s.id === selectedId) ?? null;

  return (
    <div className="flex h-screen bg-gray-950 text-gray-100 overflow-hidden">
      {/* Sidebar esquerda */}
      <aside className="w-64 shrink-0 border-r border-gray-800 flex flex-col">
        <div className="p-5 border-b border-gray-800">
          <div className="flex items-center gap-2 mb-1">
            <Camera className="text-violet-400" size={22} />
            <span className="font-bold text-lg tracking-tight text-white">
              SnapVault
            </span>
          </div>
          <p className="text-xs text-gray-500">
            {screenshots.length} captura
            {screenshots.length !== 1 ? "s" : ""}
          </p>
        </div>

        <div className="p-4">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            />
            <input
              className="w-full bg-gray-800 rounded-lg pl-8 pr-3 py-2 text-sm placeholder-gray-500 border border-gray-700 focus:border-violet-500 focus:outline-none"
              placeholder="Buscar prints..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="px-4 pb-2 text-xs font-semibold text-gray-500 uppercase tracking-wider">
          Galeria
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1">
          {loading ? (
            <div className="text-center text-gray-600 py-8 text-sm">
              Carregando...
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center text-gray-600 py-8 text-sm">
              {search ? "Nenhum resultado" : "Nenhum print ainda"}
            </div>
          ) : (
            filtered.map((s) => (
              <button
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors group ${
                  selectedId === s.id
                    ? "bg-violet-600/20 border border-violet-500/40"
                    : "hover:bg-gray-800 border border-transparent"
                }`}
              >
                <p className="text-sm font-medium truncate text-gray-200">
                  {s.name ?? <span className="italic text-gray-500">Sem nome</span>}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {formatDate(s.created_at)}
                </p>
              </button>
            ))
          )}
        </div>

        <div className="p-4 border-t border-gray-800">
          <button
            onClick={() => navigate("/capture")}
            className="w-full flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-500 text-white font-medium py-2.5 px-4 rounded-lg transition-colors text-sm"
          >
            <Camera size={16} />
            Novo print
          </button>
          <p className="text-center text-xs text-gray-600 mt-2">
            <Keyboard size={11} className="inline mr-1" />
            Ctrl+Shift+S para capturar
          </p>
        </div>
      </aside>

      {/* Área principal */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {selected ? (
          <>
            {/* Toolbar do preview */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
              <div>
                <h2 className="font-semibold text-white">
                  {selected.name ?? (
                    <span className="italic text-gray-400">Sem nome</span>
                  )}
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {formatSize(selected.width, selected.height)} ·{" "}
                  {formatDate(selected.created_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleCopy(selected)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm text-gray-300 transition-colors"
                >
                  <Copy size={14} />
                  {copySuccess === selected.id ? "Copiado!" : "Copiar"}
                </button>
                <button
                  onClick={() => navigate(`/editor/${selected.id}`)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm text-gray-300 transition-colors"
                >
                  <Pencil size={14} />
                  Editar
                </button>
                <button
                  onClick={() => handleDelete(selected)}
                  disabled={deleting === selected.id}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-900/50 hover:bg-red-800/60 text-sm text-red-300 transition-colors disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  {deleting === selected.id ? "Removendo..." : "Remover"}
                </button>
              </div>
            </div>

            {/* Preview da imagem */}
            <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-gray-900/50">
              <img
                src={`asset://localhost/${encodeURIComponent(selected.file_path)}`}
                alt={selected.name ?? "Screenshot"}
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl border border-gray-700"
                onError={(e) => {
                  // fallback para carregar via file protocol
                  const target = e.currentTarget;
                  if (!target.src.startsWith("file://")) {
                    target.src = `file://${selected.file_path}`;
                  }
                }}
              />
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-600">
            <Image size={64} strokeWidth={1} className="mb-4 opacity-30" />
            <p className="text-lg font-medium">Selecione um print</p>
            <p className="text-sm mt-1">
              ou pressione{" "}
              <kbd className="px-2 py-0.5 bg-gray-800 rounded text-gray-400 text-xs">
                Ctrl+Shift+S
              </kbd>{" "}
              para capturar
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
