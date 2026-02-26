'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Mic, Square, Send, Volume2, User, Bot } from 'lucide-react';

interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: number;
  id: string;
  isFloating?: boolean;
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'system',
      content:
        'You are a bored, politely passive-aggressive HOA manager who gives short, practical, rule-focused answers.',
      id: 'system-prompt',
    },
  ]);

  const [input, setInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [continuousListening, setContinuousListening] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const continuousListeningRef = useRef(continuousListening);
  const messagesRef = useRef(messages);

  /* -----------------------------
   Scroll
  ----------------------------- */
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    continuousListeningRef.current = continuousListening;
  }, [continuousListening]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  /* -----------------------------
   Speech Auto Submit
  ----------------------------- */
  const handleAutoSubmit = async (text: string) => {
    if (!text.trim() || isLoading) return;

    const userMessage: Message = {
      role: 'user',
      content: text.trim(),
      timestamp: Date.now(),
      id: `user-${Date.now()}`,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [...messagesRef.current, userMessage].map((msg) => ({
            role: msg.role,
            content: msg.content,
          })),
        }),
      });

      if (!response.ok) throw new Error('Failed to get response');

      const assistantMessage = await response.json();

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: assistantMessage.content,
          timestamp: Date.now(),
          id: `assistant-${Date.now()}`,
        },
      ]);

      await speakText(assistantMessage.content);
    } catch {
      const errorMsg = 'Technical issue. Try again later.';

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: errorMsg,
          timestamp: Date.now(),
          id: `error-${Date.now()}`,
        },
      ]);

      await speakText(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };

  /* -----------------------------
   Speech Recognition Init
  ----------------------------- */
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Use Chrome or Edge for speech features.');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => setIsListening(true);

    recognition.onresult = (event: any) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;

        if (event.results[i].isFinal) {
          finalTranscript += transcript + ' ';
        } else {
          interimTranscript += transcript;
        }
      }

      if (interimTranscript) setInput(interimTranscript);

      if (finalTranscript) {
        const fullText = finalTranscript.trim();

        if (fullText && continuousListeningRef.current) {
          setInput(fullText);
          recognition.stop();

          setTimeout(() => handleAutoSubmit(fullText), 500);
        }
      }
    };

    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);

    recognitionRef.current = recognition;

    return () => recognition.stop();
  }, []);

  const startSpeechRecognition = () => {
    if (recognitionRef.current && !isListening) {
      try {
        recognitionRef.current.start();
      } catch {}
    }
  };

  const stopSpeechRecognition = () => {
    recognitionRef.current?.stop();
    setIsListening(false);
  };

  useEffect(() => {
    if (continuousListening && !isSpeaking && !isListening && !isLoading) {
      const timer = setTimeout(startSpeechRecognition, 500);
      return () => clearTimeout(timer);
    }
  }, [continuousListening, isSpeaking, isListening, isLoading]);

  /* -----------------------------
   Recording + Transcription
  ----------------------------- */
  const startRecording = async () => {
    try {
      if (continuousListening && streamRef.current) {
        const mediaRecorder = new MediaRecorder(streamRef.current);

        mediaRecorderRef.current = mediaRecorder;
        chunksRef.current = [];

        mediaRecorder.ondataavailable = (e) => chunksRef.current.push(e.data);

        mediaRecorder.onstop = async () => {
          const audioBlob = new Blob(chunksRef.current, {
            type: 'audio/webm',
          });

          await transcribeAudio(audioBlob);

          if (continuousListening && !isSpeaking) {
            setTimeout(startRecording, 100);
          }
        };

        mediaRecorder.start();
        setIsRecording(true);
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      streamRef.current = stream;

      const mediaRecorder = new MediaRecorder(stream);

      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) =>
        chunksRef.current.push(e.data);

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(chunksRef.current, {
          type: 'audio/webm',
        });

        await transcribeAudio(audioBlob);

        if (continuousListening && !isSpeaking) {
          setTimeout(startRecording, 100);
        } else if (!continuousListening) {
          stream.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch {
      alert('Microphone access required.');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setIsRecording(false);
  };

  const transcribeAudio = async (audioBlob: Blob) => {
    try {
      setIsLoading(true);

      const formData = new FormData();
      formData.append(
        'file',
        new File([audioBlob], 'audio.webm', {
          type: 'audio/webm',
        })
      );

      const response = await fetch('/api/speech', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) throw new Error('Transcription failed');

      const data = await response.json();
      setInput(data.text);
    } catch (error: any) {
      alert(error.message || 'Speech error');
    } finally {
      setIsLoading(false);
    }
  };

  /* -----------------------------
   Text To Speech
  ----------------------------- */
  const speakText = async (text: string) => {
    try {
      if (isListening) stopSpeechRecognition();
      if (isRecording) stopRecording();

      setIsSpeaking(true);

      const response = await fetch('/api/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });

      if (!response.ok) throw new Error('Speech synthesis failed');

      if (!response.headers.get('Content-Type')?.includes('audio/mpeg'))
        throw new Error('Invalid speech response');

      const audioBlob = await response.blob();

      const audio = new Audio(URL.createObjectURL(audioBlob));
      audioRef.current = audio;

      audio.onended = () => {
        setIsSpeaking(false);

        if (continuousListeningRef.current)
          setTimeout(startSpeechRecognition, 500);
      };

      await audio.play();
    } catch (error: any) {
      setIsSpeaking(false);

      if (continuousListeningRef.current)
        setTimeout(startSpeechRecognition, 100);

      alert(error.message);
    }
  };

  /* -----------------------------
   Chat Submit
  ----------------------------- */
  const submitMessage = async (text: string) => {
    if (!text.trim() || isLoading) return;

    const userMessage: Message = {
      role: 'user',
      content: text.trim(),
      timestamp: Date.now(),
      id: `user-${Date.now()}`,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [...messages, userMessage].map((msg) => ({
            role: msg.role,
            content: msg.content,
          })),
        }),
      });

      if (!response.ok) throw new Error('Chat failed');

      const assistantMessage = await response.json();

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: assistantMessage.content,
          timestamp: Date.now(),
          id: `assistant-${Date.now()}`,
        },
      ]);

      if (continuousListening)
        await speakText(assistantMessage.content);
    } catch {
      const errorMsg = 'Sorry, try again later.';

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: errorMsg,
          timestamp: Date.now(),
          id: `error-${Date.now()}`,
        },
      ]);

      if (continuousListening) await speakText(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitMessage(input);
  };

  /* -----------------------------
   Render
  ----------------------------- */
  return (
    <div className="min-h-screen bg-[#f8f6f1]">
      <div className="container mx-auto max-w-4xl px-3 py-8">
        <div className="bg-[#faf9f6] border-4 border-black shadow-sm">
          <div className="h-[700px] flex flex-col">

            {/* Header */}
            <div className="p-4 bg-[#f2f0ea] border-b-4 border-black">
              <div className="flex justify-between items-start gap-4">
                <div>
                  <h1 className="text-3xl font-bold uppercase tracking-tight">
                    AI POET CHAT
                  </h1>
                  <p className="text-xs opacity-80 max-w-md leading-snug">
                    Chat with the bored curt HOA manager. Keep requests brief.
                  </p>
                </div>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6 bg-[#faf9f6]">
              {messages.slice(1).map((message) => (
                <div
                  key={message.id}
                  className={`flex items-start gap-3 ${
                    message.role === 'user'
                      ? 'justify-end'
                      : 'justify-start'
                  }`}
                >
                  {message.role === 'assistant' && (
                    <div className="w-8 h-8 border-2 border-black flex items-center justify-center bg-white">
                      <Bot size={16} />
                    </div>
                  )}

                  <div
                    className={`flex flex-col max-w-[70%] ${
                      message.role === 'user'
                        ? 'items-end'
                        : 'items-start'
                    }`}
                  >
                    <div
                      className={`border-2 border-black p-3 shadow-sm ${
                        message.role === 'user'
                          ? 'bg-black text-white'
                          : 'bg-white text-black'
                      }`}
                    >
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">
                        {message.content}
                      </p>
                    </div>

                    {message.role === 'assistant' && (
                      <button
                        onClick={() => speakText(message.content)}
                        className="mt-1 text-xs font-mono border border-black px-2 py-1 hover:bg-black hover:text-white transition"
                      >
                        ▶ PLAY RESPONSE
                      </button>
                    )}

                    {message.timestamp && (
                      <span className="text-[10px] mt-1 font-mono opacity-70 uppercase">
                        {new Date(message.timestamp).toLocaleTimeString()}
                      </span>
                    )}
                  </div>

                  {message.role === 'user' && (
                    <div className="w-8 h-8 border-2 border-black flex items-center justify-center bg-white">
                      <User size={16} />
                    </div>
                  )}
                </div>
              ))}

              {isLoading && (
                <div className="flex justify-start items-center gap-2">
                  <div className="w-8 h-8 border-2 border-black flex items-center justify-center bg-white">
                    <Bot size={16} />
                  </div>
                  <div className="border-2 border-black p-3 bg-white">
                    <div className="flex gap-2">
                      <div className="w-2 h-2 bg-black animate-bounce"></div>
                      <div className="w-2 h-2 bg-black animate-bounce [animation-delay:150ms]"></div>
                      <div className="w-2 h-2 bg-black animate-bounce [animation-delay:300ms]"></div>
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <div className="p-3 bg-[#f2f0ea] border-t-4 border-black">
              <form onSubmit={handleSubmit} className="flex items-center gap-2">

                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    isListening
                      ? 'Listening. Speak clearly.'
                      : 'State your matter briefly.'
                  }
                  className={`flex-1 p-2 border-2 border-black text-sm focus:outline-none ${
                    isListening
                      ? 'bg-black text-white placeholder-white font-mono'
                      : 'bg-white text-black'
                  }`}
                  disabled={isLoading}
                  readOnly={isListening}
                />

                <button
                  type="button"
                  onClick={isRecording ? stopRecording : startRecording}
                  className={`p-2 border-2 border-black transition ${
                    isRecording
                      ? 'bg-black text-white animate-pulse'
                      : 'bg-white'
                  }`}
                  disabled={isLoading || continuousListening}
                >
                  {isRecording ? <Square size={16} /> : <Mic size={16} />}
                </button>

                <button
                  type="submit"
                  disabled={!input.trim() || isLoading}
                  className="p-2 bg-black text-white border-2 border-black hover:opacity-80 disabled:opacity-40"
                >
                  <Send size={16} />
                </button>

              </form>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}