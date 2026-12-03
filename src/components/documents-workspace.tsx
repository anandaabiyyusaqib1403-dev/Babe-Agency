"use client";

import { useMemo, useRef, useState } from "react";
import {
  Search,
  Upload,
  FileText,
  FileSpreadsheet,
  FileImage,
  File,
  Download,
  Trash2,
  Eye,
  FolderOpen,
  X,
} from "lucide-react";

type DocumentItem = {
  id: string;
  name: string;
  category: string;
  client: string;
  type: string;
  size: string;
  uploadedAt: string;
};

type UploadPayload = {
  name: string;
  category: string;
  client: string;
  invoice: string;
  description: string;
  file: File;
};

type Props = {
  documents: DocumentItem[];
  clients: { id: string; name: string }[];
  onUpload: (payload: UploadPayload) => Promise<void>;
  onPreview?: (document: DocumentItem) => void;
  onDownload?: (document: DocumentItem) => void;
  onDelete?: (document: DocumentItem) => void;
};

const categories = [
  "All Documents",
  "Client Documents",
  "Invoices & Payment Proofs",
  "Contracts & Legal",
  "Proposals & Sales",
  "Finance & Planning",
  "Company Documents",
];

export default function DocumentsWorkspace({
  documents,
  clients,
  onUpload,
  onPreview,
  onDownload,
  onDelete,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Client Documents");
  const [client, setClient] = useState("Agency document");
  const [invoice, setInvoice] = useState("No invoice");
  const [description, setDescription] = useState("");
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("All Documents");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [dragging, setDragging] = useState(false);

  const filteredDocuments = useMemo(() => {
    return documents.filter((doc) => {
      const matchesSearch =
        doc.name.toLowerCase().includes(search.toLowerCase());

      const matchesCategory =
        activeCategory === "All Documents" ||
        doc.category === activeCategory;

      return matchesSearch && matchesCategory;
    });
  }, [documents, search, activeCategory]);

  const selectFile = (selected: File | null) => {
    if (!selected) return;

    const allowed = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|jpg|jpeg|png)$/i;

    if (!allowed.test(selected.name)) {
      alert("Format file tidak didukung.");
      return;
    }

    if (selected.size > 4 * 1024 * 1024) {
      alert("Ukuran file maksimal 4 MB.");
      return;
    }

    setFile(selected);
    setUploadError("");

    if (!name) {
      setName(selected.name.replace(/\.[^/.]+$/, ""));
    }
  };

  const handleUpload = async () => {
    if (!file || !name.trim()) return;

    try {
      setUploading(true);
      setUploadError("");

      await onUpload({
        name,
        category,
        client,
        invoice,
        description,
        file,
      });

      setFile(null);
      setName("");
      setDescription("");
      setInvoice("No invoice");

      if (inputRef.current) inputRef.current.value = "";
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "Upload dokumen gagal. Silakan coba lagi.",
      );
    } finally {
      setUploading(false);
    }
  };

  const formatSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(0)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  const getIcon = (type: string) => {
    if (["XLS", "XLSX"].includes(type.toUpperCase()))
      return FileSpreadsheet;

    if (["JPG", "JPEG", "PNG"].includes(type.toUpperCase()))
      return FileImage;

    return FileText;
  };

  return (
    <main className="min-w-0 space-y-6 pb-10">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 text-xs text-slate-500">
            BABE STUDIO / Documents / Archive
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#174F3B]">
            Files & Documents
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage, organize, and access your agency documents.
          </p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#174F3B] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#103D2D]"
        >
          <Upload size={16} />
          Upload document
        </button>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Total Documents", value: documents.length },
          {
            label: "Client Documents",
            value: documents.filter((d) => d.category === "Client Documents").length,
          },
          {
            label: "Contracts & Legal",
            value: documents.filter((d) => d.category === "Contracts & Legal").length,
          },
          {
            label: "Other Documents",
            value: documents.filter(
              (d) =>
                !["Client Documents", "Contracts & Legal"].includes(d.category),
            ).length,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold text-[#174F3B]">
              {item.value}
            </p>
          </div>
        ))}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="mb-5">
          <h2 className="font-semibold text-slate-900">Upload document</h2>
          <p className="mt-1 text-sm text-slate-500">
            Upload and organize files in your agency library.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium text-slate-700">
            Document name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter document name"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#174F3B] focus:ring-2 focus:ring-[#174F3B]/10"
            />
          </label>

          <label className="space-y-1.5 text-sm font-medium text-slate-700">
            Category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#174F3B]"
            >
              {categories.slice(1).map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 text-sm font-medium text-slate-700">
            Related client
            <select
              value={client}
              onChange={(e) => setClient(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#174F3B]"
            >
              <option>Agency document</option>
              {clients.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 text-sm font-medium text-slate-700">
            Related invoice
            <select
              value={invoice}
              onChange={(e) => setInvoice(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#174F3B]"
            >
              <option>No invoice</option>
            </select>
          </label>
        </div>

        <label className="mt-4 block space-y-1.5 text-sm font-medium text-slate-700">
          Description
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="Add document details (optional)"
            className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-[#174F3B]"
          />
        </label>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            selectFile(e.dataTransfer.files[0] || null);
          }}
          onClick={() => inputRef.current?.click()}
          className={`mt-4 cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition ${
            dragging
              ? "border-[#174F3B] bg-[#EAF2ED]"
              : "border-slate-300 bg-slate-50 hover:border-[#174F3B]"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png"
            className="hidden"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => selectFile(e.target.files?.[0] || null)}
          />

          <Upload className="mx-auto text-[#174F3B]" size={25} />
          <p className="mt-3 text-sm font-medium text-slate-800">
            Drop your file here or browse
          </p>
          <p className="mt-1 text-xs text-slate-500">
            PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, JPG, PNG · Max 4 MB
          </p>

          {file && (
            <div className="mx-auto mt-4 flex max-w-md items-center justify-between rounded-lg border bg-white p-3 text-left">
              <div className="flex min-w-0 items-center gap-2">
                <File size={20} className="shrink-0 text-[#174F3B]" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-slate-500">
                    {formatSize(file.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFile(null);
                  if (inputRef.current) inputRef.current.value = "";
                }}
                className="p-1 text-slate-400 hover:text-red-600"
                aria-label="Remove selected file"
              >
                <X size={18} />
              </button>
            </div>
          )}
        </div>

        {uploadError && (
          <p className="mt-3 text-sm text-red-600" role="alert">
            {uploadError}
          </p>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={handleUpload}
            disabled={!file || !name.trim() || uploading}
            className="rounded-lg bg-[#174F3B] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#103D2D] disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {uploading ? "Uploading..." : "Upload document"}
          </button>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="font-semibold text-slate-900">Document library</h2>
              <p className="mt-1 text-xs text-slate-500">
                {filteredDocuments.length} documents found
              </p>
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                size={17}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search documents..."
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-[#174F3B]"
              />
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setActiveCategory(item)}
                aria-pressed={activeCategory === item}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  activeCategory === item
                    ? "border-[#174F3B] bg-[#EAF2ED] text-[#174F3B]"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[750px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Document</th>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="px-5 py-3 font-medium">Client</th>
                <th className="px-5 py-3 font-medium">File size</th>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filteredDocuments.map((doc) => {
                const Icon = getIcon(doc.type);

                return (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="rounded-lg bg-[#EAF2ED] p-2 text-[#174F3B]">
                          <Icon size={19} />
                        </div>
                        <div>
                          <p className="font-medium text-slate-800">{doc.name}</p>
                          <p className="text-xs text-slate-400">
                            {doc.type.toUpperCase()}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-slate-600">{doc.category}</td>
                    <td className="px-5 py-4 text-slate-600">{doc.client}</td>
                    <td className="px-5 py-4 text-slate-600">{doc.size}</td>
                    <td className="px-5 py-4 text-slate-500">{doc.uploadedAt}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onPreview?.(doc)}
                          className="rounded-md p-2 text-slate-500 hover:bg-slate-100"
                          aria-label="Preview"
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDownload?.(doc)}
                          className="rounded-md p-2 text-slate-500 hover:bg-slate-100"
                          aria-label="Download"
                        >
                          <Download size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete?.(doc)}
                          className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          aria-label="Delete"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredDocuments.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-16 text-center">
                    <FolderOpen
                      className="mx-auto mb-3 text-slate-300"
                      size={32}
                    />
                    <p className="font-medium text-slate-700">
                      No documents found
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Try another search or category.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
