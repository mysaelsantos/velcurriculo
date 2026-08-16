import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileText,
  FileType,
  FileUp,
  Image as ImageIcon,
  List,
  Paperclip,
  PenTool,
  ScanLine,
  Sparkles,
  Smartphone,
  Upload,
} from 'lucide-react';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import {
  IMPORT_FILE_ACCEPT,
  getImportFileValidationError,
} from '../services/importFileValidation';
import { StableModalOverlay } from './StableModalOverlay';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (file: File) => Promise<void>;
  onStartFromScratch: () => void;
  isAnalyzing: boolean;
  stableOverlay?: boolean;
}

type ImportStep = 'choice' | 'upload' | 'work-history';

const CTPS_LOGO_SRC = '/22-CTPS-Digital.webp';

const isPdfFile = (file: File) => (
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
);

const ImportCvSourcePicker: React.FC<{ onWorkHistoryClick: () => void }> = ({ onWorkHistoryClick }) => (
  <div
    className="relative mx-auto w-full max-w-[360px] overflow-visible"
    style={{
      '--background': '214 60% 98%',
      '--card': '0 0% 98%',
      '--border': '214 42% 86%',
      '--foreground': '221 39% 18%',
      '--muted': '214 70% 94%',
      '--muted-foreground': '217 11% 45%',
      '--primary': '218 100% 42%',
      color: 'hsl(221 39% 18%)',
      fontFamily: '"Noto Sans", ui-sans-serif, system-ui, sans-serif',
    } as React.CSSProperties}
  >
    <div className="flex flex-col items-center justify-center gap-2">
      <div className="flex min-h-[46px] w-[82%] min-w-0 items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-left shadow-sm transition-transform hover:scale-[1.01]">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/10">
          <FileText className="h-3.5 w-3.5 text-red-500" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">Arquivo PDF</div>
        </div>
        <div className="h-5 w-5 shrink-0 rounded-full border-2 border-border" />
      </div>

      <button
        type="button"
        onClick={onWorkHistoryClick}
        className="relative z-10 flex min-h-[58px] w-[92%] min-w-0 items-center gap-2.5 rounded-xl border-2 border-primary bg-card px-3 py-2.5 text-left shadow-lg transition-transform hover:scale-[1.01]"
        style={{ transform: 'translateX(7px) rotate(1deg)' }}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-blue-50 ring-1 ring-blue-100">
          <img src={CTPS_LOGO_SRC} alt="" className="h-full w-full object-cover" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">Carteira de trabalho</span>
          <span className="block truncate text-[10px] text-muted-foreground">Importe dados do PDF</span>
        </span>
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-white">
          <svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" fill="currentColor" viewBox="0 0 256 256" className="h-3.5 w-3.5">
            <path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm45.66,85.66-56,56a8,8,0,0,1-11.32,0l-24-24a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32Z" />
          </svg>
        </span>
        <svg className="absolute -right-1 top-1/2 h-7 w-7" viewBox="0 0 24 24" style={{ filter: 'drop-shadow(rgba(0, 0, 0, 0.15) 0px 2px 4px)' }}>
          <path d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87c.48 0 .72-.58.38-.92L6.35 2.88a.5.5 0 0 0-.85.33Z" fill="white" stroke="white" strokeWidth="2" strokeLinejoin="round" />
          <path d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87c.48 0 .72-.58.38-.92L6.35 2.88a.5.5 0 0 0-.85.33Z" fill="#1a1a1a" />
          <path d="M6.5 5v10l2.5-2.5h3.5L6.5 5Z" fill="url(#importCursorShine)" opacity="0.3" />
          <defs>
            <linearGradient id="importCursorShine" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="white" stopOpacity="0.8" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </linearGradient>
          </defs>
        </svg>
      </button>

      <div className="flex min-h-[46px] w-[82%] min-w-0 items-center gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-left shadow-sm transition-transform hover:scale-[1.01]">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600/10">
          <FileText className="h-3.5 w-3.5 text-blue-600" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">Word / DOCX</div>
        </div>
        <div className="h-5 w-5 shrink-0 rounded-full border-2 border-border" />
      </div>
    </div>
  </div>
);

const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onImport,
  onStartFromScratch,
  isAnalyzing,
  stableOverlay = false,
}) => {
  const [step, setStep] = useState<ImportStep>('choice');
  const [dragActive, setDragActive] = useState(false);
  const [selectedImportFile, setSelectedImportFile] = useState<File | null>(null);
  const [workHistoryPdf, setWorkHistoryPdf] = useState<File | null>(null);
  const [showDownloadTips, setShowDownloadTips] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const workHistoryInputRef = useRef<HTMLInputElement>(null);
  useModalScrollLock(isOpen, stableOverlay);

  useEffect(() => {
    if (!isOpen) {
      setStep('choice');
      setDragActive(false);
      setSelectedImportFile(null);
      setWorkHistoryPdf(null);
      setShowDownloadTips(false);
    }
  }, [isOpen]);

  const resetAndClose = () => {
    setStep('choice');
    setDragActive(false);
    setSelectedImportFile(null);
    setWorkHistoryPdf(null);
    setShowDownloadTips(false);
    onClose();
  };

  const handleClose = () => {
    if (!isAnalyzing) resetAndClose();
  };

  const handleStartFromScratch = () => {
    setStep('choice');
    setSelectedImportFile(null);
    setWorkHistoryPdf(null);
    onStartFromScratch();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelect(e.target.files[0]);
      e.target.value = '';
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (file: File) => {
    const validationError = getImportFileValidationError(file);

    if (validationError) {
      alert(validationError);
      return;
    }

    setSelectedImportFile(file);
  };

  const handleAnalyzeSelectedFile = async () => {
    if (!selectedImportFile) {
      alert('Selecione um arquivo para analisar.');
      return;
    }

    const validationError = getImportFileValidationError(selectedImportFile);
    if (validationError) {
      alert(validationError);
      setSelectedImportFile(null);
      return;
    }

    await onImport(selectedImportFile);
  };

  const handleWorkHistoryFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const validationError = getImportFileValidationError(file, { pdfOnly: true });
    if (validationError || !isPdfFile(file)) {
      alert(validationError || 'Envie o PDF da Carteira de Trabalho Digital.');
      event.target.value = '';
      return;
    }

    setWorkHistoryPdf(file);
  };

  const handleAnalyzeWorkHistoryPdf = async () => {
    if (!workHistoryPdf) {
      alert('Selecione o PDF da Carteira de Trabalho Digital para analisar.');
      return;
    }

    const validationError = getImportFileValidationError(workHistoryPdf, { pdfOnly: true });
    if (validationError || !isPdfFile(workHistoryPdf)) {
      alert(validationError || 'Envie um arquivo PDF válido da Carteira de Trabalho Digital.');
      return;
    }

    await onImport(workHistoryPdf);
  };

  if (!isOpen) return null;

  return (
    <StableModalOverlay enabled={stableOverlay} className="z-[200]">
      <div
        className={`app-modal-backdrop backdrop-blur-sm ${stableOverlay ? 'nav-experiment-modal-backdrop' : 'transition-opacity'}`}
        onClick={handleClose}
      />

      <div
        className={`relative flex h-[620px] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl app-modal-scroll-panel ${stableOverlay ? 'nav-experiment-modal-panel' : 'animate-fade-in-scale'}`}
        data-modal-scroll-allowed
      >
        <div className="flex min-h-0 flex-1 flex-col p-4 pt-7 md:p-6 md:pt-8">
          {isAnalyzing ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-12 text-center space-y-6">
              <div className="relative">
                <div className="h-20 w-20 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <Sparkles className="h-8 w-8 animate-pulse text-blue-600" />
                </div>
              </div>
              <div>
                <h3 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">A IA está trabalhando...</h3>
                <p className="mx-auto mt-2 max-w-sm text-gray-500">
                  Estamos lendo seu arquivo e organizando suas informações. Isso leva apenas alguns segundos.
                </p>
              </div>
              <div className="flex animate-pulse gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-600">
                <FileType className="h-4 w-4" />
                <span>Extraindo textos e imagens</span>
              </div>
            </div>
          ) : step === 'choice' ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              <div className="px-2 text-center">
                <h2 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">Como você prefere começar?</h2>
              </div>

              <div className="grid gap-3 md:grid-cols-2 md:gap-4">
                <button
                  type="button"
                  onClick={() => setStep('upload')}
                  className="group flex min-h-[76px] w-full items-center rounded-xl border-2 border-blue-100 bg-white p-3 text-left shadow-sm transition-all duration-300 hover:border-blue-500 hover:bg-blue-50"
                >
                  <div className="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-blue-600 transition-transform group-hover:scale-110">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div className="flex-1">
                    <h3 className="mb-0.5 text-sm font-bold leading-tight text-gray-800">Importar com IA</h3>
                    <p className="text-xs leading-snug text-gray-600 md:text-sm md:leading-relaxed">
                      Envie seu currículo em <b>PDF, Word ou Foto</b>.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleStartFromScratch}
                  className="group flex min-h-[76px] w-full items-center rounded-xl border-2 border-blue-100 bg-white p-3 text-left shadow-sm transition-all duration-300 hover:border-blue-500 hover:bg-blue-50"
                >
                  <div className="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-blue-600 transition-transform group-hover:scale-110">
                    <PenTool className="h-5 w-5" />
                  </div>
                  <div className="flex-1">
                    <h3 className="mb-0.5 text-sm font-bold leading-tight text-gray-800">Começar do zero</h3>
                    <p className="text-xs leading-snug text-gray-600 md:text-sm md:leading-relaxed">
                      Preencher dados manualmente.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setStep('work-history')}
                  className="group flex min-h-[76px] w-full items-center rounded-xl border-2 border-blue-100 bg-white p-3 text-left shadow-sm transition-all duration-300 hover:border-blue-500 hover:bg-blue-50 md:col-span-2"
                >
                  <div className="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-blue-600 transition-transform group-hover:scale-110">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <h3 className="mb-0.5 text-sm font-bold leading-tight text-gray-800">Importar da Carteira de Trabalho</h3>
                    <p className="text-xs leading-snug text-gray-600 md:text-sm md:leading-relaxed">
                      Preencher dados com PDF da CTPS Digital.
                    </p>
                  </div>
                </button>
              </div>

              <div className="pt-8">
                <ImportCvSourcePicker onWorkHistoryClick={() => setStep('work-history')} />
              </div>
              <div className="h-10 shrink-0" aria-hidden="true" />
            </div>
          ) : step === 'work-history' ? (
            showDownloadTips ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="mx-auto w-full max-w-lg pt-2 text-center">
                  <h2 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">
                    Como baixar o PDF?
                  </h2>
                  <p className="mt-2 text-sm font-medium text-gray-500">
                    Siga os passos no app Carteira de Trabalho Digital.
                  </p>
                </div>

                <div className="mx-auto mt-9 flex-1 space-y-4 overflow-y-auto pr-1 w-full max-w-lg">
                  {[
                    {
                      icon: <Smartphone className="h-4 w-4" />,
                      text: <>Abra o App <strong>"Carteira de Trabalho Digital"</strong>.</>,
                    },
                    {
                      icon: <Upload className="h-4 w-4" />,
                      text: <>Toque em <strong>"Enviar Carteira de Trabalho Digital"</strong>.</>,
                    },
                    {
                      icon: <List className="h-4 w-4" />,
                      text: <>Selecione os contratos de trabalho que deseja usar.</>,
                    },
                    {
                      icon: <FileText className="h-4 w-4" />,
                      text: <>Toque no ícone de <strong>PDF</strong> no canto inferior direito.</>,
                    },
                    {
                      icon: <Download className="h-4 w-4" />,
                      text: <>Salve o arquivo PDF no seu celular ou computador.</>,
                    },
                    {
                      icon: <Paperclip className="h-4 w-4" />,
                      text: <>Anexe o arquivo salvo aqui.</>,
                    },
                  ].map((stepItem, index) => (
                    <div key={index} className="flex items-start gap-3 text-left">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                        {stepItem.icon}
                      </span>
                      <p className="pt-1 text-sm leading-relaxed text-gray-600 md:text-base">
                        {stepItem.text}
                      </p>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowDownloadTips(false)}
                  className="mx-auto mt-4 flex min-h-[52px] w-full max-w-lg items-center justify-center rounded-xl bg-vel-600 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-blue-500/20 transition hover:bg-vel-700"
                >
                  Entendi
                </button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <button
                  type="button"
                  onClick={() => {
                    setShowDownloadTips(false);
                    setStep('choice');
                  }}
                  className="inline-flex w-fit items-center gap-2 rounded-full px-2.5 py-1.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Voltar
                </button>

                <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
                  <div className="flex flex-1 flex-col items-center justify-center pb-4 text-center">
                    <div className="mb-4 flex h-[72px] w-[72px] items-center justify-center text-blue-600" aria-hidden="true">
                      <FileUp className="h-14 w-14 stroke-[1.75]" />
                    </div>

                    <h2 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">
                      Preenchimento automático
                    </h2>
                    <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-gray-500 md:text-base">
                      Anexe o PDF da sua Carteira de Trabalho Digital para preencher automaticamente os dados que a IA conseguir identificar no currículo.
                    </p>

                    <button
                      type="button"
                      onClick={() => setShowDownloadTips(true)}
                      className="mt-4 inline-flex items-center justify-center text-sm font-extrabold text-blue-700 transition hover:text-blue-800 hover:underline"
                      aria-expanded={showDownloadTips}
                    >
                      Como baixar o PDF?
                    </button>
                  </div>

                  <div className="w-full space-y-3 pb-2">
                    <label
                      htmlFor="work-history-pdf-upload"
                      className="flex min-h-[72px] w-full cursor-pointer items-center gap-3 rounded-xl border-2 border-blue-100 bg-blue-50/50 px-4 py-3 text-left transition hover:border-blue-300 hover:bg-blue-50"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-700 shadow-sm">
                        <Paperclip className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-extrabold text-gray-900">
                          {workHistoryPdf ? workHistoryPdf.name : 'Selecionar PDF'}
                        </span>
                        <span className="block truncate text-xs font-medium text-gray-500">
                          PDF exportado da Carteira de Trabalho Digital
                        </span>
                      </span>
                    </label>
                    <input
                      ref={workHistoryInputRef}
                      id="work-history-pdf-upload"
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={handleWorkHistoryFileChange}
                    />

                    <button
                      type="button"
                      onClick={handleAnalyzeWorkHistoryPdf}
                      disabled={!workHistoryPdf || isAnalyzing}
                      className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-vel-600 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-blue-500/20 transition hover:bg-vel-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
                    >
                      <ScanLine className="h-5 w-5 shrink-0" />
                      <span>Analisar PDF</span>
                    </button>

                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="flex min-h-0 flex-1 flex-col animate-fade-in-scale">
              <div className="min-h-0 space-y-6 overflow-y-auto pr-1">
              <div className="px-2 text-center">
                <h2 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">Envie seu arquivo</h2>
                <p className="mt-2 text-gray-500">Nossa IA aceita PDF, DOCX (Word) ou fotos legíveis.</p>
              </div>

              <div
                className={`relative flex h-64 w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition-all duration-300 ${
                  dragActive
                    ? 'scale-[1.02] border-blue-500 bg-blue-50'
                    : selectedImportFile
                      ? 'border-blue-300 bg-blue-50/70 hover:border-blue-400'
                      : 'border-gray-300 bg-gray-50 hover:border-gray-400 hover:bg-gray-100'
                }`}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleFileChange}
                  accept={IMPORT_FILE_ACCEPT}
                />

                <div className="pointer-events-none flex flex-col items-center space-y-4 p-6">
                  <div className={`rounded-full bg-white p-4 shadow-sm transition-transform ${dragActive ? 'scale-110' : ''}`}>
                    {dragActive ? (
                      <Upload className="h-8 w-8 animate-bounce text-blue-600" />
                    ) : (
                      <Upload className="h-8 w-8 text-gray-400" />
                    )}
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-semibold text-gray-700">
                      {dragActive
                        ? 'Solte o arquivo aqui'
                        : selectedImportFile
                          ? selectedImportFile.name
                          : 'Clique ou arraste seu arquivo'}
                    </p>
                    <p className="mt-1 text-sm text-gray-400">
                      {selectedImportFile
                        ? 'Arquivo anexado. Clique abaixo para analisar.'
                        : 'PDF, DOCX, JPG, PNG ou WEBP (Máx 10MB)'}
                    </p>
                  </div>
                  <div className="mt-2 flex gap-3 opacity-60">
                    <div className="flex items-center gap-1 rounded bg-gray-200 px-2 py-1 text-[10px] font-bold uppercase text-gray-500">
                      <FileText className="h-3 w-3" /> PDF / DOCX
                    </div>
                    <div className="flex items-center gap-1 rounded bg-gray-200 px-2 py-1 text-[10px] font-bold uppercase text-gray-500">
                      <ImageIcon className="h-3 w-3" /> JPG / PNG / WEBP
                    </div>
                  </div>
                </div>
              </div>
              </div>

              <div className="mt-auto space-y-6 pt-6">
              <button
                type="button"
                onClick={handleAnalyzeSelectedFile}
                disabled={!selectedImportFile || isAnalyzing}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-vel-600 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-blue-500/20 transition hover:bg-vel-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
              >
                <ScanLine className="h-5 w-5 shrink-0" />
                <span>Analisar arquivo</span>
              </button>

              <p className="text-center text-xs text-gray-400">
                Seus dados estão seguros e são processados apenas para gerar o currículo.
              </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </StableModalOverlay>
  );
};

export default ImportModal;
