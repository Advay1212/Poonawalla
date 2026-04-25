import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../lib/api";
import TopBar from "../components/TopBar";
import AiAvatar from "../components/AiAvatar";
import { Mic, MicOff, Square, Play, ArrowRight, Loader2, CheckCircle2, Video as VideoIcon, Volume2 } from "lucide-react";

// Lookup helper (replaces a nested ternary for readability)
const STAGE_SUBTITLES = {
  permission: "Standing by",
  consent: "Awaiting consent",
  processing: "Evaluating your profile…",
};
const AVATAR_SUBTITLES = {
  speaking: "Speaking…",
  listening: "Listening…",
  thinking: "Thinking…",
};
function wizardSubtitle(stage, avatarState) {
  return STAGE_SUBTITLES[stage] || AVATAR_SUBTITLES[avatarState] || "Standing by";
}

export default function Wizard() {
  const { sessionId } = useParams();
  const nav = useNavigate();

  const [session, setSession] = useState(null);
  const [prompts, setPrompts] = useState([]);
  const [stage, setStage] = useState("permission"); // permission | consent | recording | processing
  const [promptIdx, setPromptIdx] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [transcripts, setTranscripts] = useState({});
  const [consentChecked, setConsentChecked] = useState(false);
  const [frameSent, setFrameSent] = useState(false);
  const [processingStep, setProcessingStep] = useState("");
  const [timer, setTimer] = useState(0);

  // Avatar / TTS
  const [avatarState, setAvatarState] = useState("idle");
  const [ttsUrl, setTtsUrl] = useState(null);
  const ttsCacheRef = useRef({}); // { [index]: blobUrl }

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const mediaRecRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/sessions/${sessionId}`);
        setSession(data);
        const { data: p } = await api.get(`/prompts`);
        setPrompts(p.prompts);
      } catch (e) {
        toast.error("Session not found");
        nav("/");
      }
    })();
    return () => stopStream();
    // Only re-run when session id changes — other references are stable setters / navigator.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const startStream = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setStage("consent");
    } catch (e) {
      toast.error("Camera & microphone access is required");
    }
  };

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    clearInterval(timerRef.current);
  };

  // Fetch TTS audio for a prompt (cached)
  const speakPrompt = async (idx) => {
    if (!prompts[idx]) return;
    try {
      setAvatarState("thinking");
      let url = ttsCacheRef.current[idx];
      if (!url) {
        const welcome = idx === 0
          ? `Hi, I am Aria, your AI loan advisor from Poonawalla Fincorp. ${prompts[idx].question}`
          : prompts[idx].question;
        const { data } = await api.post("/tts", { text: welcome });
        const bin = atob(data.audio_base64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        const blob = new Blob([arr], { type: data.mime || "audio/mpeg" });
        url = URL.createObjectURL(blob);
        ttsCacheRef.current[idx] = url;
      }
      setTtsUrl(url);
      setAvatarState("speaking");
    } catch (e) {
      setAvatarState("idle");
      if (process.env.NODE_ENV === "development") {
        // eslint-disable-next-line no-console
        console.warn("TTS failed", e);
      }
    }
  };

  // Auto speak when entering recording stage or changing prompt
  useEffect(() => {
    if (stage === "recording" && prompts.length > 0) {
      speakPrompt(promptIdx);
    }
    if (stage === "processing") setAvatarState("thinking");
    if (stage === "consent") setAvatarState("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, promptIdx, prompts.length]);

  const captureFrameAndSend = async () => {
    if (!videoRef.current || !streamRef.current) return;
    try {
      const v = videoRef.current;
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth || 640;
      canvas.height = v.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
      const fd = new FormData();
      fd.append("frame", blob, "frame.jpg");
      await api.post(`/sessions/${sessionId}/frame`, fd, { headers: { "Content-Type": "multipart/form-data" } });
      setFrameSent(true);
    } catch (e) {
      if (process.env.NODE_ENV === "development") {
        // eslint-disable-next-line no-console
        console.warn("Frame upload failed, continuing", e);
      }
    }
  };

  const confirmConsent = async () => {
    if (!consentChecked) {
      toast.error("Please confirm consent to continue");
      return;
    }
    setIsBusy(true);
    try {
      await api.post(`/sessions/${sessionId}/consent`, {
        consent_given: true,
        consent_text: "I consent to Poonawalla Fincorp processing my audio, video, and personal data for loan evaluation.",
      });
      setStage("recording");
      setPromptIdx(0);
      // Fire & forget: capture one face frame for age estimation
      setTimeout(captureFrameAndSend, 800);
    } catch (e) {
      toast.error("Could not save consent");
    } finally {
      setIsBusy(false);
    }
  };

  const startRecording = async () => {
    if (!streamRef.current) return;
    // Cancel any ongoing TTS and switch avatar to listening
    setTtsUrl(null);
    setAvatarState("listening");
    chunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
    const audioOnly = new MediaStream(streamRef.current.getAudioTracks());
    const rec = new MediaRecorder(audioOnly, { mimeType: mime });
    rec.ondataavailable = (e) => e.data && e.data.size && chunksRef.current.push(e.data);
    rec.onstop = handleStop;
    mediaRecRef.current = rec;
    rec.start();
    setIsRecording(true);
    setTimer(0);
    timerRef.current = setInterval(() => setTimer((t) => t + 1), 1000);
  };

  const stopRecording = () => {
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      mediaRecRef.current.stop();
    }
    clearInterval(timerRef.current);
    setIsRecording(false);
  };

  const handleStop = async () => {
    setIsBusy(true);
    setAvatarState("thinking");
    try {
      const blob = new Blob(chunksRef.current, { type: "audio/webm" });
      const fd = new FormData();
      fd.append("audio", blob, "answer.webm");
      fd.append("prompt_index", promptIdx);
      const { data } = await api.post(`/sessions/${sessionId}/answer`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setTranscripts((m) => ({ ...m, [promptIdx]: data.transcript || "(no speech detected)" }));
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Transcription failed");
    } finally {
      setIsBusy(false);
      setAvatarState("idle");
    }
  };

  const nextPrompt = async () => {
    if (promptIdx < prompts.length - 1) {
      setPromptIdx((i) => i + 1);
      setTimer(0);
    } else {
      await runProcessing();
    }
  };

  const runProcessing = async () => {
    setStage("processing");
    const steps = [
      "Finalising transcripts (Whisper STT)…",
      "Analysing video frame for age signals…",
      "Extracting structured applicant data (GPT-4o)…",
      "Evaluating risk & policy compliance…",
      "Generating personalised loan offer…",
    ];
    let i = 0;
    const interval = setInterval(() => {
      setProcessingStep(steps[i % steps.length]);
      i++;
    }, 1200);
    try {
      await api.post(`/sessions/${sessionId}/process`);
      clearInterval(interval);
      stopStream();
      nav(`/result/${sessionId}`);
    } catch (e) {
      clearInterval(interval);
      toast.error(e?.response?.data?.detail || "Processing failed");
      setStage("recording");
    }
  };

  if (!session) {
    return <div className="min-h-screen grid place-items-center"><Loader2 className="animate-spin" /></div>;
  }

  const currentPrompt = prompts[promptIdx];
  const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="min-h-screen bg-ink-900 text-white flex flex-col">
      <TopBar variant="dark" />

      <div className="flex-1 relative overflow-hidden">
        {/* Video feed */}
        <div className="absolute inset-0 bg-gradient-to-br from-ink-900 via-[#0b1222] to-black">
          <video ref={videoRef} muted playsInline className="w-full h-full object-cover opacity-90" data-testid="wizard-video" />
        </div>

        {/* Overlay layer */}
        <div className="relative z-10 max-w-[1440px] mx-auto h-full px-6 md:px-10 py-8 grid grid-rows-[auto_1fr_auto] gap-6 min-h-[calc(100vh-80px)]">

          {/* Top status bar */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AiAvatar
                state={avatarState}
                audioUrl={avatarState === "speaking" ? ttsUrl : null}
                onEnded={() => setAvatarState("idle")}
                label="Aria · AI Advisor"
                subtitle={wizardSubtitle(stage, avatarState)}
              />
              {stage === "recording" && (
                <button
                  onClick={() => speakPrompt(promptIdx)}
                  className="btn btn-ghost !py-2 !px-3 text-xs text-white border-white/30"
                  data-testid="replay-prompt-button"
                  title="Replay the question"
                >
                  <Volume2 className="w-3.5 h-3.5 mr-1" /> Replay
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="glass-dark px-4 py-2 font-mono text-[11px] uppercase tracking-[0.25em] flex items-center gap-3">
                {isRecording ? (<><span className="w-2 h-2 bg-signal rec-dot rounded-full" /> REC · {fmtTime(timer)}</>) : (
                  <><span className="w-2 h-2 bg-white/50 rounded-full" /> SESSION · {session.session_id.slice(0, 8)}</>
                )}
              </div>
              <div className="hidden md:flex gap-1 font-mono text-[10px] uppercase tracking-[0.25em]">
                {prompts.map((p, i) => (
                  <div key={p.key} className={`w-10 h-1 ${i < promptIdx ? "bg-white" : i === promptIdx ? "bg-signal" : "bg-white/20"}`} />
                ))}
              </div>
            </div>
          </div>

          {/* Center: prompt bubble */}
          <div className="grid lg:grid-cols-12 gap-6 items-end pb-6">
            <div className="lg:col-span-7 space-y-4">
              {stage === "permission" && (
                <div className="glass p-8 text-ink-900 fade-up max-w-xl">
                  <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-2">Step 00 · Permissions</div>
                  <h2 className="font-heading text-3xl font-bold mb-3">Grant camera & microphone</h2>
                  <p className="text-ink-500 mb-6">We need access to capture your responses and one still frame for identity verification.</p>
                  <button onClick={startStream} className="btn btn-primary" data-testid="grant-permissions-button">
                    <VideoIcon className="w-4 h-4 mr-2" /> Enable Camera & Mic
                  </button>
                </div>
              )}

              {stage === "consent" && (
                <div className="glass p-8 text-ink-900 fade-up max-w-xl">
                  <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-2">Step 01 · Consent</div>
                  <h2 className="font-heading text-3xl font-bold mb-3">Recorded consent</h2>
                  <p className="text-ink-500 mb-4">Your video, voice and responses will be processed by AI for the purpose of loan evaluation. This is stored securely and audit-logged.</p>
                  <label className="flex items-start gap-3 cursor-pointer mb-6">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      data-testid="consent-checkbox"
                      className="mt-1 w-5 h-5 accent-signal"
                    />
                    <span className="text-sm">I, <b>{session.applicant_name}</b>, consent to Poonawalla Fincorp processing my audio, video and personal data.</span>
                  </label>
                  <button onClick={confirmConsent} disabled={isBusy} className="btn btn-primary" data-testid="confirm-consent-button">
                    Continue <ArrowRight className="w-4 h-4 ml-2" />
                  </button>
                </div>
              )}

              {stage === "recording" && currentPrompt && (
                <div className="glass p-8 text-ink-900 fade-up">
                  <div className="flex items-center justify-between mb-2">
                    <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500">
                      Question {promptIdx + 1} of {prompts.length} · {currentPrompt.key}
                    </div>
                    {frameSent && <div className="font-mono text-[10px] text-emerald-700 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />FRAME CAPTURED</div>}
                  </div>
                  <h2 className="font-heading text-2xl md:text-3xl font-bold leading-snug" data-testid="current-prompt">
                    {currentPrompt.question}
                  </h2>
                  {transcripts[promptIdx] && (
                    <div className="mt-6 hairline-t pt-4">
                      <div className="font-mono text-[10px] uppercase tracking-[0.25em] text-ink-500 mb-1">Your answer · transcribed</div>
                      <div className="text-ink-900 leading-relaxed" data-testid={`transcript-${promptIdx}`}>{transcripts[promptIdx]}</div>
                    </div>
                  )}
                </div>
              )}

              {stage === "processing" && (
                <div className="glass p-8 text-ink-900 fade-up max-w-xl">
                  <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-ink-500 mb-3">Processing</div>
                  <h2 className="font-heading text-2xl font-bold mb-6">Our Agentic AI is thinking…</h2>
                  <div className="font-mono text-sm caret" data-testid="processing-step">{processingStep || "Starting pipeline…"}</div>
                </div>
              )}
            </div>

            {/* Right column: self-view / transcripts summary */}
            <div className="lg:col-span-5 space-y-3">
              {stage === "recording" && (
                <div className="glass-dark p-4 font-mono text-[11px] uppercase tracking-[0.25em] opacity-80">
                  <div className="mb-2">Transcripts So Far</div>
                  <div className="space-y-2 max-h-56 overflow-auto no-sb">
                    {prompts.slice(0, promptIdx).map((p, i) => (
                      <div key={p.key} className="text-white/80 normal-case tracking-normal font-sans text-xs">
                        <span className="text-signal">{i + 1}.</span> {transcripts[i] || "—"}
                      </div>
                    ))}
                    {prompts.slice(0, promptIdx).length === 0 && <div className="text-white/40">No answers yet</div>}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom control bar */}
          {stage === "recording" && (
            <div className="glass-dark flex flex-wrap items-center justify-between px-6 py-4 gap-4">
              <div className="flex items-center gap-4">
                {!isRecording ? (
                  <button onClick={startRecording} disabled={isBusy} className="btn btn-primary" data-testid="start-recording-button">
                    <Mic className="w-4 h-4 mr-2" /> Start Recording
                  </button>
                ) : (
                  <button onClick={stopRecording} className="btn btn-secondary" data-testid="stop-recording-button">
                    <Square className="w-4 h-4 mr-2" /> Stop
                  </button>
                )}
                {transcripts[promptIdx] && !isRecording && (
                  <button onClick={startRecording} className="btn btn-ghost text-white border-white/30" data-testid="retake-button">
                    Retake
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <div className="font-mono text-[11px] uppercase tracking-[0.25em] opacity-70 hidden md:block">
                  {isBusy ? "Transcribing…" : transcripts[promptIdx] ? "Ready to continue" : "Awaiting answer"}
                </div>
                <button
                  onClick={nextPrompt}
                  disabled={!transcripts[promptIdx] || isBusy}
                  className="btn btn-primary disabled:opacity-40 disabled:cursor-not-allowed"
                  data-testid="next-prompt-button"
                >
                  {promptIdx < prompts.length - 1 ? (<>Next Question <ArrowRight className="w-4 h-4 ml-2" /></>) : (<>Finish & Evaluate <Play className="w-4 h-4 ml-2" /></>)}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
