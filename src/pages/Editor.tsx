/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  Save,
  Type,
  Minus,
  Square,
  Circle,
  Pencil,
  Trash2,
  Undo2,
  Download,
} from "lucide-react";
import { getScreenshotById, saveScreenshot, updateScreenshotName } from "../lib/db";

type Tool = "select" | "pen" | "text" | "line" | "rect" | "circle";

export default function Editor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fabricRef = useRef<any>(null);

  const [activeTool, setActiveTool] = useState<Tool>("select");
  const [color, setColor] = useState("#a855f7");
  const [brushSize, setBrushSize] = useState(3);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [screenshotName, setScreenshotName] = useState("");
  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const [filePath, setFilePath] = useState<string>("");

  useEffect(() => {
    if (!id) return;
    getScreenshotById(Number(id)).then((s) => {
      if (!s) { navigate("/"); return; }
      setScreenshotName(s.name ?? "");
      setFilePath(s.file_path);
      // Tenta carregar via asset protocol, fallback para file://
      const tryLoad = (src: string) => {
        const img = new Image();
        img.onload = () => { setImgSrc(src); setLoading(false); };
        img.onerror = () => {
          if (!src.startsWith("file://")) {
            tryLoad(`file://${s.file_path}`);
          } else {
            setLoading(false);
          }
        };
        img.src = src;
      };
      tryLoad(`asset://localhost/${encodeURIComponent(s.file_path)}`);
    });
  }, [id, navigate]);

  useEffect(() => {
    if (!imgSrc || !canvasEl.current || !containerRef.current) return;
    let fc: any = null;

    // Fabric v5 usa import dinâmico para evitar SSR issues
    import("fabric" as any).then((mod: any) => {
      const fabric = mod.fabric ?? mod;
      const container = containerRef.current!;
      const cw = container.clientWidth;
      const ch = container.clientHeight;

      fc = new fabric.Canvas(canvasEl.current!, {
        width: cw,
        height: ch,
        isDrawingMode: false,
      });
      fabricRef.current = fc;

      fabric.Image.fromURL(imgSrc, (img: any) => {
        if (!img) return;
        const scaleX = cw / img.width;
        const scaleY = ch / img.height;
        const scale = Math.min(scaleX, scaleY);
        img.set({
          left: (cw - img.width * scale) / 2,
          top: (ch - img.height * scale) / 2,
          scaleX: scale,
          scaleY: scale,
          selectable: false,
          evented: false,
        });
        fc.add(img);
        fc.renderAll();
      }, { crossOrigin: "anonymous" });

      let drawing = false;
      let startX = 0;
      let startY = 0;
      let currentShape: any = null;

      fc.on("mouse:down", (opt: any) => {
        const tool = (fabricRef as any)._tool ?? "select";
        if (tool === "select" || tool === "pen") return;
        drawing = true;
        startX = opt.pointer.x;
        startY = opt.pointer.y;

        if (tool === "text") {
          const col = (fabricRef as any)._color ?? "#a855f7";
          const t = new fabric.IText("Texto", {
            left: startX, top: startY, fill: col, fontSize: 20, fontFamily: "system-ui",
          });
          fc.add(t);
          fc.setActiveObject(t);
          t.enterEditing();
          drawing = false;
        }
      });

      fc.on("mouse:move", (opt: any) => {
        if (!drawing) return;
        const tool = (fabricRef as any)._tool ?? "select";
        const col = (fabricRef as any)._color ?? "#a855f7";
        const size = (fabricRef as any)._size ?? 3;
        const px = opt.pointer.x;
        const py = opt.pointer.y;
        if (currentShape) fc.remove(currentShape);

        if (tool === "line") {
          currentShape = new fabric.Line([startX, startY, px, py], {
            stroke: col, strokeWidth: size, selectable: true,
          });
        } else if (tool === "rect") {
          currentShape = new fabric.Rect({
            left: Math.min(startX, px), top: Math.min(startY, py),
            width: Math.abs(px - startX), height: Math.abs(py - startY),
            stroke: col, strokeWidth: size, fill: "transparent",
          });
        } else if (tool === "circle") {
          currentShape = new fabric.Ellipse({
            left: Math.min(startX, px), top: Math.min(startY, py),
            rx: Math.abs(px - startX) / 2, ry: Math.abs(py - startY) / 2,
            stroke: col, strokeWidth: size, fill: "transparent",
          });
        }

        if (currentShape) { fc.add(currentShape); fc.renderAll(); }
      });

      fc.on("mouse:up", () => {
        drawing = false;
        currentShape = null;
      });
    });

    return () => { fc?.dispose(); fabricRef.current = null; };
  }, [imgSrc]);

  // Armazena tool/color/size no ref para acesso dentro dos event listeners
  useEffect(() => {
    (fabricRef as any)._tool = activeTool;
    (fabricRef as any)._color = color;
    (fabricRef as any)._size = brushSize;

    const fc = fabricRef.current;
    if (!fc) return;
    fc.isDrawingMode = activeTool === "pen";
    if (fc.freeDrawingBrush) {
      fc.freeDrawingBrush.color = color;
      fc.freeDrawingBrush.width = brushSize;
    }
    fc.renderAll?.();
  }, [activeTool, color, brushSize]);

  function handleUndo() {
    const fc = fabricRef.current;
    if (!fc) return;
    const objs = fc.getObjects();
    if (objs.length > 1) { fc.remove(objs[objs.length - 1]); fc.renderAll(); }
  }

  function handleDeleteSelected() {
    const fc = fabricRef.current;
    if (!fc) return;
    fc.getActiveObjects().forEach((o: any) => fc.remove(o));
    fc.discardActiveObject();
    fc.renderAll();
  }

  async function handleSave() {
    const fc = fabricRef.current;
    if (!fc || !id) return;
    setSaving(true);
    try {
      const dataUrl: string = fc.toDataURL({ format: "png", quality: 1 });
      const b64 = dataUrl.replace("data:image/png;base64,", "");
      const result = await invoke<{ file_path: string; width: number; height: number }>(
        "save_screenshot",
        { imageBase64: b64, name: screenshotName.trim() || null }
      );
      await saveScreenshot(screenshotName.trim() || null, result.file_path, result.width, result.height);
      if (screenshotName.trim()) await updateScreenshotName(Number(id), screenshotName.trim());
      navigate("/");
    } catch (e) {
      console.error("Erro ao salvar:", e);
      alert("Erro ao salvar a imagem editada.");
    } finally {
      setSaving(false);
    }
  }

  function handleExport() {
    const fc = fabricRef.current;
    if (!fc) return;
    const dataUrl: string = fc.toDataURL({ format: "png", quality: 1 });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${screenshotName || "screenshot"}.png`;
    a.click();
  }

  void filePath; // usado no futuro para recarregar

  const tools: { id: Tool; icon: React.ReactNode; label: string }[] = [
    { id: "select", icon: <Square size={18} />, label: "Selecionar" },
    { id: "pen",    icon: <Pencil size={18} />, label: "Caneta" },
    { id: "text",   icon: <Type size={18} />,   label: "Texto" },
    { id: "line",   icon: <Minus size={18} />,  label: "Linha" },
    { id: "rect",   icon: <Square size={18} />, label: "Retângulo" },
    { id: "circle", icon: <Circle size={18} />, label: "Círculo" },
  ];

  if (loading) {
    return (
      <div className="flex h-screen bg-gray-950 items-center justify-center">
        <div className="text-center text-gray-400">
          <div className="w-8 h-8 border-2 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          Carregando editor...
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-gray-950 overflow-hidden">
      <header className="flex items-center gap-3 px-4 py-3 border-b border-gray-800 shrink-0">
        <button onClick={() => navigate("/")} className="flex items-center gap-1.5 text-gray-400 hover:text-white transition-colors text-sm">
          <ArrowLeft size={16} /> Voltar
        </button>
        <div className="h-5 w-px bg-gray-700" />
        <input
          type="text"
          value={screenshotName}
          onChange={(e) => setScreenshotName(e.target.value)}
          placeholder="Nome do print..."
          className="flex-1 max-w-xs bg-transparent border-b border-gray-700 focus:border-violet-500 px-1 py-0.5 text-sm text-white placeholder-gray-600 focus:outline-none"
        />
        <div className="ml-auto flex items-center gap-2">
          <button onClick={handleExport} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-700 text-gray-300 hover:text-white text-sm transition-colors">
            <Download size={14} /> Exportar
          </button>
          <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium transition-colors disabled:opacity-50">
            <Save size={14} /> {saving ? "Salvando..." : "Salvar cópia"}
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-16 shrink-0 border-r border-gray-800 flex flex-col items-center py-4 gap-1">
          {tools.map((t) => (
            <button key={t.id} title={t.label} onClick={() => setActiveTool(t.id)}
              className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${activeTool === t.id ? "bg-violet-600 text-white" : "text-gray-500 hover:text-gray-200 hover:bg-gray-800"}`}>
              {t.icon}
            </button>
          ))}
          <div className="w-8 h-px bg-gray-800 my-2" />
          <button title="Desfazer" onClick={handleUndo} className="w-10 h-10 rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-200 hover:bg-gray-800 transition-colors">
            <Undo2 size={18} />
          </button>
          <button title="Deletar selecionado" onClick={handleDeleteSelected} className="w-10 h-10 rounded-lg flex items-center justify-center text-gray-500 hover:text-red-400 hover:bg-gray-800 transition-colors">
            <Trash2 size={18} />
          </button>
          <div className="w-8 h-px bg-gray-800 my-2" />
          <div className="relative w-10 h-10 flex items-center justify-center">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" title="Cor" />
            <div className="w-6 h-6 rounded-full border-2 border-gray-600 pointer-events-none" style={{ backgroundColor: color }} />
          </div>
          <div className="flex flex-col items-center gap-1 mt-2">
            {[2, 4, 8].map((s) => (
              <button key={s} title={`${s}px`} onClick={() => setBrushSize(s)}
                className={`w-8 flex items-center justify-center py-1.5 rounded transition-colors ${brushSize === s ? "bg-violet-600/30" : "hover:bg-gray-800"}`}>
                <div className="rounded-full bg-gray-300" style={{ width: Math.min(s + 4, 20), height: s }} />
              </button>
            ))}
          </div>
        </aside>

        <div ref={containerRef} className="flex-1 bg-gray-900 overflow-hidden">
          <canvas ref={canvasEl} />
        </div>
      </div>
    </div>
  );
}
