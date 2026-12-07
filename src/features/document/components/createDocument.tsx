"use client";

import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertCircle, CheckCircle2, RotateCcw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useForm } from "@tanstack/react-form";
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { DocumentSchemaType } from "../documentSchema";
import { useCreateDocument, useFileUpload } from "../documentHook";
import { useFetchAllAuthors } from "../../author/authorHook";
import {
  ContentLanguage,
  contentLanguagesDict,
  ContentType,
  contentTypesDict,
} from "../constants";
import { useStore } from "@tanstack/react-form";
import DocumentCover from "./documentCover";
import { MAX_PDF_SIZE_MB } from "@/lib/constants/files";

const CreateDocument = () => {
  const [file, setFile] = useState<File | null>(null);
  // Guards against a second upload starting before React has re-rendered the
  // disabled state (double tap on mobile), which would register the same PDF
  // twice.
  const uploadInFlight = useRef(false);
  const { data: authors } = useFetchAllAuthors();

  const [fileData, setFileData] = useState<{
    fileId: string;
    totalPages: number;
    coverId: string;
    coverUrl: string;
  } | null>(null);

  const {
    mutate: mutateFile,
    reset: resetFileUpload,
    isPending: isFileUploading,
    isSuccess: isFileUploadSuccess,
    error: fileUploadError,
    progress: uploadProgress,
    stage: uploadStage,
  } = useFileUpload();

  const { mutate } = useCreateDocument();

  const form = useForm({
    defaultValues: {
      id: "",
      file_id: "",
      title: "",
      description: "",
      author_id: "",
      content_language: "en",
      content_type: "book",
      total_pages: 0,
      read_page: 0,
      tags: [],
    } satisfies DocumentSchemaType,
    onSubmit: async () => {
      if (fileData?.coverId) {
        mutate({
          document: {
            id: "",
            file_id: form.getFieldValue("file_id"),
            title: form.getFieldValue("title"),
            author_id: form.getFieldValue("author_id"),
            description: form.getFieldValue("description"),
            total_pages: form.getFieldValue("total_pages"),
            read_page: form.getFieldValue("read_page"),
            content_language: form.getFieldValue(
              "content_language",
            ) as ContentLanguage,
            content_type: form.getFieldValue("content_type") as ContentType,
          },
          imageId: fileData?.coverId,
        });
      }
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const selectedFile = input.files?.[0];
    // Clear the input so picking the same file again after an error fires
    // onChange again.
    input.value = "";

    if (!(selectedFile instanceof File) || uploadInFlight.current) return;

    uploadInFlight.current = true;
    setFile(selectedFile);
    mutateFile(selectedFile, {
      onSuccess: (data) => {
        setFileData(data);
        form.setFieldValue("file_id", data.fileId);
        form.setFieldValue("total_pages", data.totalPages);
      },
      onSettled: () => {
        uploadInFlight.current = false;
      },
    });
  };

  const handleReset = () => {
    form.reset();
    setFile(null);
    setFileData(null);
    resetFileUpload();
  };

  const { file_id, author_id, title, description } = useStore(
    form.store,
    (state) => state.values,
  );
  const canSubmit = Boolean(file_id && author_id && title && description);

  const isProcessing = isFileUploading && uploadStage === "processing";
  const hasCover = isFileUploadSuccess && Boolean(fileData?.coverUrl);
  const errorMessage = fileUploadError?.message;

  return (
    <form
      className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:flex-row md:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        form.handleSubmit();
      }}
    >
      {/* Preview column: preview -> upload status. Stacks above the form on mobile. */}
      <div className="flex w-full shrink-0 flex-col gap-3 md:sticky md:top-4 md:w-72 lg:w-80">
        {/* The box has a fixed, viewport-aware height so it can never push the
            form off-screen, and it is the same box for every state (empty,
            uploading, done) so nothing jumps when the cover arrives. */}
        <div className="flex justify-center">
          <div className="relative aspect-3/4 h-[min(42svh,22rem)] shrink-0 overflow-hidden rounded-lg border-2 border-border bg-card md:h-[min(60svh,26rem)]">
            <Input
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              className="hidden"
              id="file-upload"
              disabled={isFileUploading || isFileUploadSuccess}
            />
            {hasCover && fileData ? (
              <DocumentCover
                src={fileData.coverUrl}
                title={form.getFieldValue("title") || file?.name || "Document"}
                sizes="(min-width: 768px) 20rem, 60vw"
                priority
              />
            ) : (
              <Label
                htmlFor="file-upload"
                aria-disabled={isFileUploading}
                className={`absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center transition ${
                  isFileUploading
                    ? "cursor-progress"
                    : "cursor-pointer hover:bg-accent"
                }`}
              >
                {isFileUploading ? (
                  <>
                    <Spinner className="size-12" />
                    <span className="text-sm font-medium">
                      {isProcessing
                        ? "Preparing your cover…"
                        : `Uploading… ${uploadProgress}%`}
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="size-14 text-primary" aria-hidden />
                    <span className="text-sm font-medium">
                      Tap to choose a PDF
                    </span>
                    <span className="text-xs text-foreground/40">
                      PDF up to {MAX_PDF_SIZE_MB}MB
                    </span>
                  </>
                )}
              </Label>
            )}
          </div>
        </div>

        {/* Upload status */}
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-10 flex-col items-center gap-2 text-center text-xs"
        >
          {isFileUploading ? (
            <>
              <div className="h-1.5 w-full max-w-60 overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full bg-primary transition-all ${
                    isProcessing ? "w-full animate-pulse" : ""
                  }`}
                  style={isProcessing ? undefined : { width: `${uploadProgress}%` }}
                />
              </div>
              <p className="text-muted-foreground">
                {isProcessing
                  ? "Reading pages and generating the cover"
                  : "Keep this page open until the upload finishes"}
              </p>
            </>
          ) : errorMessage ? (
            <p className="flex items-start justify-center gap-1.5 text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{errorMessage}</span>
            </p>
          ) : hasCover ? (
            <p className="flex items-center justify-center gap-1.5 text-muted-foreground">
              <CheckCircle2 className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span className="truncate">
                {file?.name ?? "PDF"} · {fileData?.totalPages} pages
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground">
              Upload a PDF to generate its cover automatically.
            </p>
          )}
        </div>
      </div>

      {/* Form column */}
      <div className="flex min-w-0 flex-1 flex-col rounded-md border-2 border-border bg-background">
        <div className="flex flex-1 flex-col gap-4 p-4">
          <h1 className="text-lg field-legend">File Details</h1>
          <FieldGroup>
            <form.Field name="title">
              {(field) => {
                return (
                  <Field className="flex flex-col gap-4">
                    <FieldLabel>Title:</FieldLabel>
                    <Input
                      placeholder="Title"
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                      onBlur={field.handleBlur}
                    />
                  </Field>
                );
              }}
            </form.Field>

            <form.Field name="author_id">
              {(field) => (
                <Field className="flex flex-col gap-4">
                  <FieldLabel>Author:</FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(val) => field.handleChange(val)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select an author" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {authors &&
                          authors.map((author) => (
                            <SelectItem key={author.id} value={author.id}>
                              {author.full_name}
                            </SelectItem>
                          ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </form.Field>

            <form.Field name="description">
              {(field) => (
                <Field className="flex flex-col gap-4">
                  <FieldLabel>Description:</FieldLabel>
                  <Textarea
                    placeholder="Write your description here..."
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    onBlur={field.handleBlur}
                    className="max-h-36"
                    maxLength={500}
                  />
                </Field>
              )}
            </form.Field>

            <form.Field name="content_language">
              {(field) => (
                <Field className="flex flex-col gap-4">
                  <FieldLabel>Language:</FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(val) =>
                      field.handleChange(val as typeof field.state.value)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="English" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {Object.entries(contentLanguagesDict).map(
                          ([key, label]) => (
                            <SelectItem key={key} value={key}>
                              {label}
                            </SelectItem>
                          ),
                        )}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </form.Field>

            <form.Field name="content_type">
              {(field) => (
                <Field className="flex flex-col gap-4">
                  <FieldLabel>Type:</FieldLabel>
                  <Select
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(val) =>
                      field.handleChange(val as typeof field.state.value)
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Book" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {Object.entries(contentTypesDict).map(
                          ([key, label]) => (
                            <SelectItem key={key} value={key}>
                              {label}
                            </SelectItem>
                          ),
                        )}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </form.Field>

            <form.Field name="read_page">
              {(field) => (
                <Field>
                  <FieldLabel>your progess:</FieldLabel>
                  <InputGroup className="">
                    <InputGroupInput
                      placeholder="How much pages you already read?"
                      name={field.name}
                      value={field.state.value}
                      type="number"
                      onChange={(e) =>
                        field.handleChange(Number(e.currentTarget.value))
                      }
                    />
                    <InputGroupAddon align="inline-end">
                      / {form.getFieldValue("total_pages") || 0}
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
              )}
            </form.Field>
          </FieldGroup>
        </div>
        {/* Always reachable on mobile: sticks to the bottom of the screen
            while the form is in view, and rests below it at the end. */}
        <div className="sticky bottom-0 z-10 flex gap-4 rounded-b-md border-t border-border bg-background/95 p-4 backdrop-blur md:static md:bg-background md:backdrop-blur-none">
          <Button className="flex-1" type="submit" disabled={!canSubmit}>
            Save
          </Button>
          <Button
            className="flex items-center justify-center"
            variant="secondary"
            type="button"
            aria-label="Reset form"
            onClick={(e) => {
              e.preventDefault();
              handleReset();
            }}
          >
            <RotateCcw />
          </Button>
        </div>
      </div>
    </form>
  );
};

export default CreateDocument;
