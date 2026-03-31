"use client";

import { useState, useRef, useCallback } from "react";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ACCEPTED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(",")[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [waitingForReply, setWaitingForReply] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback((selectedFile: File) => {
    setError(null);
    setAnalysis(null);
    setChatMessages([]);
    setWaitingForReply(false);

    if (!ACCEPTED_TYPES.includes(selectedFile.type)) {
      setError("Ogiltigt filformat. Accepterade format: JPG, PNG, WebP, HEIC.");
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("Filen är för stor. Maximal filstorlek är 10 MB.");
      return;
    }

    setFile(selectedFile);
    const url = URL.createObjectURL(selectedFile);
    setPreview(url);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile) handleFile(droppedFile);
    },
    [handleFile]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selectedFile = e.target.files?.[0];
      if (selectedFile) handleFile(selectedFile);
    },
    [handleFile]
  );

  const buildApiMessages = useCallback(
    (currentChatMessages: ChatMessage[]) => {
      if (!imageBase64 || !file) return [];

      const initialUserContent = [
        {
          type: "image",
          source: {
            type: "base64",
            media_type: file.type,
            data: imageBase64,
          },
        },
        {
          type: "text",
          text: description
            ? `Analysera denna bild. Användarens beskrivning: ${description}`
            : "Analysera denna bild och ge en professionell besiktningsbedömning av eventuella skador.",
        },
      ];

      const messages: Array<{
        role: string;
        content: string | typeof initialUserContent;
      }> = [{ role: "user", content: initialUserContent }];

      for (const msg of currentChatMessages) {
        messages.push({ role: msg.role, content: msg.content });
      }

      return messages;
    },
    [imageBase64, file, description]
  );

  const handleAnalyze = async () => {
    if (!file) return;

    setLoading(true);
    setError(null);
    setAnalysis(null);
    setChatMessages([]);
    setWaitingForReply(false);

    try {
      const base64 = await fileToBase64(file);
      setImageBase64(base64);

      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: base64,
          mimeType: file.type,
          description: description || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Ett fel uppstod vid analysen.");
        return;
      }

      if (data.type === "question") {
        setChatMessages([
          { role: "assistant", content: data.content },
        ]);
        setWaitingForReply(true);
      } else {
        setAnalysis(data.content);
      }
    } catch {
      setError("Kunde inte kontakta servern. Försök igen.");
    } finally {
      setLoading(false);
    }
  };

  const handleReply = async () => {
    if (!replyText.trim()) return;

    const userMessage: ChatMessage = {
      role: "user",
      content: replyText.trim(),
    };
    const updatedMessages = [...chatMessages, userMessage];
    setChatMessages(updatedMessages);
    setReplyText("");
    setWaitingForReply(false);
    setLoading(true);
    setError(null);

    try {
      const apiMessages = buildApiMessages(updatedMessages);

      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: apiMessages }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Ett fel uppstod.");
        setWaitingForReply(true);
        return;
      }

      if (data.type === "question") {
        setChatMessages([
          ...updatedMessages,
          { role: "assistant", content: data.content },
        ]);
        setWaitingForReply(true);
      } else {
        setAnalysis(data.content);
        setWaitingForReply(false);
      }
    } catch {
      setError("Kunde inte kontakta servern. Försök igen.");
      setWaitingForReply(true);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setPreview(null);
    setDescription("");
    setAnalysis(null);
    setError(null);
    setChatMessages([]);
    setWaitingForReply(false);
    setReplyText("");
    setImageBase64(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const hasConversation = chatMessages.length > 0;

  return (
    <div className="flex flex-col flex-1 items-center bg-slate-950 min-h-screen">
      <main className="w-full max-w-3xl px-4 py-8 sm:py-12">
        {/* Header */}
        <div className="text-center mb-8 sm:mb-10">
          <h1 className="text-3xl sm:text-4xl font-bold text-slate-100 mb-3">
            Besiktningsanalys
          </h1>
          <p className="text-slate-400 text-base sm:text-lg max-w-xl mx-auto">
            Ladda upp en bild på en skada i din bostad och få en professionell
            AI-driven analys med bedömning och rekommenderade åtgärder.
          </p>
        </div>

        {/* Upload area */}
        <div className="bg-slate-800 border border-slate-700 rounded-xl p-6 shadow-lg mb-6">
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            className={`
              relative border-2 border-dashed rounded-lg p-8 sm:p-10 text-center cursor-pointer
              transition-colors duration-200
              ${
                isDragging
                  ? "border-blue-400 bg-blue-500/10"
                  : "border-slate-600 hover:border-blue-500 hover:bg-slate-700/50"
              }
            `}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.heic"
              onChange={handleInputChange}
              className="hidden"
            />

            {!preview ? (
              <div className="flex flex-col items-center gap-3">
                <svg
                  className="w-12 h-12 text-slate-500"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M12 16v-8m0 0l-3 3m3-3l3 3M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1"
                  />
                </svg>
                <div>
                  <p className="text-slate-200 font-medium text-lg">
                    Dra och släpp en bild här
                  </p>
                  <p className="text-slate-400 text-sm mt-1">
                    eller klicka för att välja fil
                  </p>
                </div>
                <p className="text-slate-500 text-xs mt-2">
                  JPG, PNG, WebP eller HEIC - max 10 MB
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4">
                <img
                  src={preview}
                  alt="Förhandsvisning"
                  className="max-h-64 sm:max-h-80 rounded-lg object-contain"
                />
                <div className="flex items-center gap-2 text-slate-300 text-sm">
                  <svg
                    className="w-4 h-4 text-green-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                  <span>{file?.name}</span>
                  <span className="text-slate-500">
                    ({((file?.size ?? 0) / 1024 / 1024).toFixed(1)} MB)
                  </span>
                </div>
                <p className="text-slate-500 text-xs">
                  Klicka eller dra en ny bild för att byta
                </p>
              </div>
            )}
          </div>

          {/* Description textarea */}
          <div className="mt-4">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              placeholder="Beskriv situationen, t.ex. &quot;Fläck i badrumstak efter kraftigt regn&quot; (valfritt)"
              className="w-full bg-slate-900 border border-slate-600 rounded-lg px-4 py-3 text-slate-200 placeholder-slate-500 text-sm resize-none focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors duration-200"
              rows={2}
            />
          </div>

          {/* Actions */}
          <div className="flex gap-3 mt-4">
            <button
              onClick={handleAnalyze}
              disabled={!file || loading}
              className={`
                flex-1 flex items-center justify-center gap-2 py-3 px-6 rounded-lg font-medium text-base
                transition-colors duration-200
                ${
                  !file || loading
                    ? "bg-blue-500/30 text-blue-300/50 cursor-not-allowed"
                    : "bg-blue-600 text-white hover:bg-blue-500 active:bg-blue-700"
                }
              `}
            >
              {loading && !hasConversation ? (
                <>
                  <LoadingSpinner size="sm" />
                  Analyserar...
                </>
              ) : (
                "Analysera skada"
              )}
            </button>

            {(file || analysis || hasConversation) && !loading && (
              <button
                onClick={handleReset}
                className="py-3 px-5 rounded-lg font-medium text-slate-300 border border-slate-600 hover:bg-slate-700 transition-colors duration-200"
              >
                Rensa
              </button>
            )}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 mb-6">
            <div className="flex items-start gap-3">
              <svg
                className="w-5 h-5 text-red-400 mt-0.5 shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <p className="text-red-300 text-sm">{error}</p>
            </div>
          </div>
        )}

        {/* Conversation */}
        {hasConversation && (
          <div className="mb-6 space-y-3">
            {chatMessages.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 ${
                    msg.role === "assistant"
                      ? "bg-slate-700/80 border border-slate-600"
                      : "bg-blue-600/80 border border-blue-500/50"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <svg
                        className="w-3.5 h-3.5 text-blue-400"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                      </svg>
                      <span className="text-xs font-medium text-slate-400">
                        Besiktningsman
                      </span>
                    </div>
                  )}
                  <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {msg.content}
                  </p>
                </div>
              </div>
            ))}

            {/* Loading indicator during conversation */}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-slate-700/80 border border-slate-600 rounded-xl px-4 py-3">
                  <div className="flex items-center gap-2">
                    <LoadingSpinner size="sm" />
                    <span className="text-sm text-slate-400">
                      Besiktningsmannen funderar...
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Reply input */}
            {waitingForReply && !loading && (
              <div className="flex gap-2 mt-3">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleReply();
                    }
                  }}
                  placeholder="Skriv ditt svar..."
                  className="flex-1 bg-slate-900 border border-slate-600 rounded-lg px-4 py-3 text-slate-200 placeholder-slate-500 text-sm resize-none focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors duration-200"
                  rows={2}
                />
                <button
                  onClick={handleReply}
                  disabled={!replyText.trim()}
                  className={`self-end py-3 px-5 rounded-lg font-medium text-sm transition-colors duration-200 ${
                    !replyText.trim()
                      ? "bg-blue-500/30 text-blue-300/50 cursor-not-allowed"
                      : "bg-blue-600 text-white hover:bg-blue-500 active:bg-blue-700"
                  }`}
                >
                  Skicka svar
                </button>
              </div>
            )}
          </div>
        )}

        {/* Loading state (initial analysis only) */}
        {loading && !hasConversation && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl p-8 text-center">
            <div className="flex flex-col items-center gap-3">
              <LoadingSpinner size="lg" />
              <p className="text-slate-300 font-medium">
                Analyserar bilden...
              </p>
              <p className="text-slate-500 text-sm">
                Detta kan ta upp till 30 sekunder
              </p>
            </div>
          </div>
        )}

        {/* Analysis result */}
        {analysis && !loading && (
          <div className="bg-slate-800 border border-slate-700 rounded-xl shadow-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-700 flex items-center gap-2">
              <svg
                className="w-5 h-5 text-green-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <h2 className="text-lg font-semibold text-slate-100">
                Analysresultat
              </h2>
            </div>
            <div className="px-6 py-5">
              <AnalysisContent text={analysis} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function LoadingSpinner({ size }: { size: "sm" | "lg" }) {
  const sizeClass = size === "sm" ? "w-5 h-5" : "w-8 h-8";
  return (
    <svg
      className={`animate-spin ${sizeClass} text-blue-400`}
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
      />
    </svg>
  );
}

function AnalysisContent({ text }: { text: string }) {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("## ")) {
      elements.push(
        <h3
          key={i}
          className="text-lg font-semibold text-blue-400 mt-5 mb-2 first:mt-0"
        >
          {line.slice(3)}
        </h3>
      );
    } else if (line.startsWith("# ")) {
      elements.push(
        <h2
          key={i}
          className="text-xl font-bold text-slate-100 mt-5 mb-2 first:mt-0"
        >
          {line.slice(2)}
        </h2>
      );
    } else if (line.startsWith("- ")) {
      elements.push(
        <div key={i} className="flex gap-2 ml-1 mb-1">
          <span className="text-blue-400 mt-0.5 shrink-0">-</span>
          <span className="text-slate-300">{renderInline(line.slice(2))}</span>
        </div>
      );
    } else if (line.startsWith("**") && line.endsWith("**")) {
      elements.push(
        <p key={i} className="font-semibold text-slate-200 mt-3 mb-1">
          {line.slice(2, -2)}
        </p>
      );
    } else if (line.trim() === "") {
      elements.push(<div key={i} className="h-2" />);
    } else {
      elements.push(
        <p key={i} className="text-slate-300 leading-relaxed mb-1">
          {renderInline(line)}
        </p>
      );
    }
  }

  return <div>{elements}</div>;
}

function renderInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}
