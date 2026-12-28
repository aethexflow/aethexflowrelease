import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileArchive,
  Eye,
  Folder,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Upload,
  Download,
  ShieldCheck,
  Terminal,
  X,
  Layers,
  Image as ImageIcon,
  Cpu,
} from 'lucide-react';

interface ZipAndVisionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ZipAndVisionModal: React.FC<ZipAndVisionModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'zip-inspector' | 'zip-creator' | 'vision'>('zip-inspector');

  // Zip Inspector state
  const [inspectZipFile, setInspectZipFile] = useState<File | null>(null);
  const [zipData, setZipData] = useState<any>(null);
  const [selectedEntryName, setSelectedEntryName] = useState<string>('');
  const [entryContent, setEntryContent] = useState<string>('');
  const [loadingInspect, setLoadingInspect] = useState<boolean>(false);
  const [loadingEntry, setLoadingEntry] = useState<boolean>(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  // Zip Creator state
  const [creatorFiles, setCreatorFiles] = useState<Array<{ name: string; content: string }>>([
    { name: 'config.json', content: '{\n  "version": "4.2.0",\n  "status": "active"\n}' },
    { name: 'script.py', content: 'print("AethexFlow secure automation script active")' },
  ]);
  const [newFileName, setNewFileName] = useState<string>('readme.md');
  const [newFileContent, setNewFileContent] = useState<string>('# AethexFlow Bundle\nGenerated securely via adm-zip engine.');
  const [targetPath, setTargetPath] = useState<string>('/tmp/aethex_bundle.zip');
  const [creatorResult, setCreatorResult] = useState<string | null>(null);
  const [loadingCreator, setLoadingCreator] = useState<boolean>(false);

  // Vision / Screen Analysis state
  const [visionImage, setVisionImage] = useState<string | null>(null);
  const [visionMime, setVisionMime] = useState<string>('image/png');
  const [visionPrompt, setVisionPrompt] = useState<string>('Analyze this screen capture or UI design in detail. Identify any layout inconsistencies, UI accessibility notes, component structure, or recommendations.');
  const [visionResult, setVisionResult] = useState<string | null>(null);
  const [loadingVision, setLoadingVision] = useState<boolean>(false);

  if (!isOpen) return null;

  // Handle Zip Inspection file upload
  const handleInspectUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setInspectZipFile(file);
    setLoadingInspect(true);
    setInspectError(null);
    setZipData(null);
    setSelectedEntryName('');
    setEntryContent('');

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = reader.result as string;
        const res = await fetch('/api/zip/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base64Data: base64 }),
        });
        const data = await res.json();
        if (data.ok) {
          setZipData(data);
        } else {
          setInspectError(data.error || 'Failed to inspect zip');
        }
        setLoadingInspect(false);
      };
      reader.onerror = () => {
        setInspectError('Failed to read file buffer');
        setLoadingInspect(false);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      setInspectError(err?.message || 'Inspection error');
      setLoadingInspect(false);
    }
  };

  // Handle Reading Zip Entry
  const handleReadEntry = async (entryName: string) => {
    if (!inspectZipFile) return;
    setSelectedEntryName(entryName);
    setLoadingEntry(true);
    setEntryContent('');

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = reader.result as string;
        const res = await fetch('/api/zip/read-entry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base64Data: base64, entryName }),
        });
        const data = await res.json();
        if (data.ok) {
          setEntryContent(data.textContent);
        } else {
          setEntryContent(`[Error: ${data.error}]`);
        }
        setLoadingEntry(false);
      };
      reader.readAsDataURL(inspectZipFile);
    } catch (err: any) {
      setEntryContent(`[Error: ${err?.message}]`);
      setLoadingEntry(false);
    }
  };

  // Handle Zip Creation
  const handleCreateZip = async () => {
    setLoadingCreator(true);
    setCreatorResult(null);
    try {
      const res = await fetch('/api/zip/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: creatorFiles, targetPath }),
      });
      const data = await res.json();
      if (data.ok) {
        setCreatorResult(`Success! Created zip archive at ${data.targetPath} containing ${data.fileCount} file(s).`);
      } else {
        setCreatorResult(`Error: ${data.error}`);
      }
    } catch (err: any) {
      setCreatorResult(`Error: ${err?.message}`);
    }
    setLoadingCreator(false);
  };

  // Handle Vision Image Upload
  const handleVisionUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVisionMime(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      setVisionImage(reader.result as string);
      setVisionResult(null);
    };
    reader.readAsDataURL(file);
  };

  // Run Vision Analysis
  const handleRunVision = async () => {
    if (!visionImage) return;
    setLoadingVision(true);
    setVisionResult(null);
    try {
      const res = await fetch('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: visionImage,
          mimeType: visionMime,
          prompt: visionPrompt,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setVisionResult(data.analysis);
      } else {
        setVisionResult(`Error: ${data.error}`);
      }
    } catch (err: any) {
      setVisionResult(`Error: ${err?.message}`);
    }
    setLoadingVision(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-5xl h-[85vh] glass-panel-red rounded-2xl flex flex-col overflow-hidden shadow-2xl border border-red-500/30"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/40">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400 shadow-lg">
              <Folder className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-wide">
                adm-zip Engine & Vision Studio
              </h2>
              <p className="text-xs text-gray-400">
                Secure ZIP Inspector, Zip-Slip Protected Reader, Creator, & Multimodal Screen Intelligence
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/10 bg-black/20 px-6 py-2 space-x-2">
          <button
            onClick={() => setActiveTab('zip-inspector')}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${
              activeTab === 'zip-inspector'
                ? 'bg-red-600 text-white shadow-lg shadow-red-600/30'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileArchive className="w-4 h-4" />
            <span>Inspect & Read ZIP</span>
          </button>
          <button
            onClick={() => setActiveTab('zip-creator')}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${
              activeTab === 'zip-creator'
                ? 'bg-red-600 text-white shadow-lg shadow-red-600/30'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Create ZIP Archive</span>
          </button>
          <button
            onClick={() => setActiveTab('vision')}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${
              activeTab === 'vision'
                ? 'bg-red-600 text-white shadow-lg shadow-red-600/30'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Vision / Screen Analysis</span>
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* TAB 1: ZIP INSPECTOR & READER */}
          {activeTab === 'zip-inspector' && (
            <div className="space-y-6">
              <div className="glass-panel-subtle rounded-2xl p-6 border border-white/10">
                <label className="block text-sm font-semibold text-white mb-2">
                  Upload ZIP Archive (.zip) for adm-zip Inspection
                </label>
                <div className="flex items-center space-x-4">
                  <label className="cursor-pointer bg-red-600/30 hover:bg-red-600/50 border border-red-500/50 text-white px-4 py-2.5 rounded-xl font-medium text-sm flex items-center space-x-2 transition-all">
                    <Upload className="w-4 h-4" />
                    <span>Choose .zip file</span>
                    <input type="file" accept=".zip" onChange={handleInspectUpload} className="hidden" />
                  </label>
                  <span className="text-xs text-gray-400">
                    {inspectZipFile ? inspectZipFile.name : 'No archive selected'}
                  </span>
                </div>
                {loadingInspect && (
                  <p className="text-xs text-red-400 mt-2 flex items-center space-x-2">
                    <Cpu className="w-4 h-4 animate-spin" />
                    <span>Inspecting archive entries safely without token binary dump...</span>
                  </p>
                )}
                {inspectError && <p className="text-xs text-red-400 mt-2">{inspectError}</p>}
              </div>

              {zipData && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Entries List */}
                  <div className="glass-panel-subtle rounded-2xl p-4 border border-white/10 space-y-3">
                    <div className="flex justify-between items-center text-xs text-gray-400 border-b border-white/10 pb-2">
                      <span>Entries: {zipData.fileCount}</span>
                      <span>Total: {zipData.totalUncompressedSize} bytes</span>
                    </div>
                    <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                      {zipData.entries.map((entry: any, i: number) => (
                        <button
                          key={i}
                          onClick={() => !entry.isDirectory && handleReadEntry(entry.entryName)}
                          disabled={entry.isDirectory}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-all ${
                            entry.isDirectory
                              ? 'opacity-50 cursor-default bg-black/20 text-gray-500'
                              : selectedEntryName === entry.entryName
                              ? 'bg-red-600/30 border border-red-500/50 text-white'
                              : 'bg-black/30 hover:bg-white/5 text-gray-300'
                          }`}
                        >
                          <div className="flex items-center space-x-2 truncate">
                            {entry.isDirectory ? <Folder className="w-3.5 h-3.5 text-yellow-400 shrink-0" /> : <FileText className="w-3.5 h-3.5 text-red-400 shrink-0" />}
                            <span className="truncate">{entry.entryName}</span>
                          </div>
                          <span className="text-[10px] text-gray-500 shrink-0 ml-2">{entry.size}B</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* File Content Preview */}
                  <div className="md:col-span-2 glass-panel-subtle rounded-2xl p-4 border border-white/10 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-white/10 text-xs text-gray-300">
                      <span className="font-semibold flex items-center space-x-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        <span>Zip-Slip Protected Reader: {selectedEntryName || 'Select a file'}</span>
                      </span>
                      {selectedEntryName && <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/20">Protected (..)</span>}
                    </div>
                    <div className="flex-1 mt-3 bg-black/50 rounded-xl p-4 font-mono text-xs text-gray-200 overflow-y-auto h-80 whitespace-pre-wrap">
                      {loadingEntry ? (
                        <div className="flex items-center justify-center h-full text-gray-400 space-x-2">
                          <Cpu className="w-5 h-5 animate-spin text-red-500" />
                          <span>Extracting entry securely...</span>
                        </div>
                      ) : entryContent ? (
                        entryContent
                      ) : (
                        <span className="text-gray-500 italic">Select a text file entry from the archive on the left to inspect its contents.</span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ZIP CREATOR */}
          {activeTab === 'zip-creator' && (
            <div className="space-y-6">
              <div className="glass-panel-subtle rounded-2xl p-6 border border-white/10 space-y-4">
                <h3 className="text-sm font-semibold text-white">Bundle Files into Target ZIP Archive</h3>
                <p className="text-xs text-gray-400">
                  Configure files to bundle and specify destination inside allowedStoragePaths (/tmp, ./public/assets). Zip-Slip path traversal protection is automatically enforced.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-gray-300">Add File to Bundle</label>
                    <input
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="Filename (e.g. docs/notes.txt)"
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:border-red-500 outline-none"
                    />
                    <textarea
                      value={newFileContent}
                      onChange={(e) => setNewFileContent(e.target.value)}
                      placeholder="File content..."
                      rows={4}
                      className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white font-mono focus:border-red-500 outline-none resize-none"
                    />
                    <button
                      onClick={() => {
                        if (!newFileName.trim()) return;
                        setCreatorFiles([...creatorFiles, { name: newFileName.trim(), content: newFileContent }]);
                        setNewFileName('');
                        setNewFileContent('');
                      }}
                      className="w-full bg-white/10 hover:bg-white/20 text-white rounded-xl py-2 text-xs font-medium transition-all"
                    >
                      + Add File to Queue
                    </button>
                  </div>

                  <div className="space-y-3 flex flex-col justify-between">
                    <div>
                      <label className="block text-xs font-semibold text-gray-300 mb-2">Queued Files ({creatorFiles.length})</label>
                      <div className="bg-black/40 border border-white/10 rounded-xl p-3 h-40 overflow-y-auto space-y-2">
                        {creatorFiles.map((f, i) => (
                          <div key={i} className="flex items-center justify-between text-xs bg-white/5 px-3 py-1.5 rounded-lg">
                            <span className="font-mono text-red-400 truncate">{f.name}</span>
                            <button
                              onClick={() => setCreatorFiles(creatorFiles.filter((_, idx) => idx !== i))}
                              className="text-gray-400 hover:text-red-400 ml-2"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-gray-300">Target Storage Path</label>
                      <input
                        type="text"
                        value={targetPath}
                        onChange={(e) => setTargetPath(e.target.value)}
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white font-mono focus:border-red-500 outline-none"
                      />
                      <button
                        onClick={handleCreateZip}
                        disabled={loadingCreator || creatorFiles.length === 0}
                        className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg shadow-red-600/30 transition-all"
                      >
                        {loadingCreator ? <Cpu className="w-4 h-4 animate-spin" /> : <FileArchive className="w-4 h-4" />}
                        <span>Create ZIP Archive</span>
                      </button>
                    </div>
                  </div>
                </div>

                {creatorResult && (
                  <div className="p-3 rounded-xl bg-black/60 border border-white/10 text-xs font-mono text-emerald-400">
                    {creatorResult}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: VISION / SCREEN ANALYSIS */}
          {activeTab === 'vision' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="glass-panel-subtle rounded-2xl p-6 border border-white/10 space-y-4">
                  <h3 className="text-sm font-semibold text-white flex items-center space-x-2">
                    <ImageIcon className="w-4 h-4 text-red-400" />
                    <span>Upload Screen Capture or UI Design</span>
                  </h3>
                  <label className="cursor-pointer border-2 border-dashed border-white/20 hover:border-red-500/50 rounded-2xl p-8 flex flex-col items-center justify-center text-center transition-all bg-black/30">
                    <Upload className="w-8 h-8 text-gray-400 mb-2" />
                    <span className="text-xs font-medium text-white">Click to upload screenshot</span>
                    <span className="text-[10px] text-gray-500 mt-1">PNG, JPG, WebP</span>
                    <input type="file" accept="image/*" onChange={handleVisionUpload} className="hidden" />
                  </label>
                  {visionImage && (
                    <div className="relative rounded-xl overflow-hidden border border-white/10 h-40 bg-black">
                      <img src={visionImage} alt="Preview" className="w-full h-full object-contain" />
                    </div>
                  )}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-gray-300">Analysis Prompt</label>
                    <textarea
                      value={visionPrompt}
                      onChange={(e) => setVisionPrompt(e.target.value)}
                      rows={3}
                      className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-xs text-white focus:border-red-500 outline-none resize-none"
                    />
                    <button
                      onClick={handleRunVision}
                      disabled={loadingVision || !visionImage}
                      className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl py-2.5 text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg shadow-red-600/30 transition-all"
                    >
                      {loadingVision ? <Cpu className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      <span>Run Multimodal Screen Analysis</span>
                    </button>
                  </div>
                </div>

                <div className="glass-panel-subtle rounded-2xl p-6 border border-white/10 flex flex-col">
                  <h3 className="text-sm font-semibold text-white mb-3 flex items-center space-x-2">
                    <Terminal className="w-4 h-4 text-emerald-400" />
                    <span>Gemini Screen Intelligence Report</span>
                  </h3>
                  <div className="flex-1 bg-black/50 rounded-xl p-4 font-mono text-xs text-gray-200 overflow-y-auto h-96 whitespace-pre-wrap">
                    {loadingVision ? (
                      <div className="flex items-center justify-center h-full text-gray-400 space-x-2">
                        <Cpu className="w-5 h-5 animate-spin text-red-500" />
                        <span>Analyzing screen image via Gemini multimodal vision...</span>
                      </div>
                    ) : visionResult ? (
                      visionResult
                    ) : (
                      <span className="text-gray-500 italic">Upload an image and run analysis to receive structured findings.</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
