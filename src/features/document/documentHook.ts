import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  createDocument,
  fetchDocument,
  fetchDocuments,
  uploadFile,
  type UploadStage,
} from "./documentApi";
import { toast } from "sonner";
import { DocumentSchemaType } from "./documentSchema";
import { useRouter } from "next/navigation";

export const useFetchDocuments = () => {
  return useQuery({
    queryKey: ["documents"],
    queryFn: fetchDocuments,
  });
};

export const useFetchDocument = (id: string) => {
  return useQuery({
    queryKey: ["documents", id],
    queryFn: async () => {
      return fetchDocument(id);
    },
  });
};

export const useFileUpload = () => {
  const toastId = "document-file-upload";
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<UploadStage | null>(null);

  const mutation = useMutation({
    mutationFn: async (fileDocument: File) => {
      return uploadFile(fileDocument, {
        onProgress: setProgress,
        onStage: setStage,
      });
    },
    onMutate: () => {
      setProgress(0);
      setStage("uploading");
      toast.loading("Uploading your file...", { id: toastId });
    },
    onError: (error) => {
      setStage(null);
      toast.error(error.message || "Error uploading your file", {
        id: toastId,
      });
    },
    onSuccess: () => {
      setStage(null);
      toast.success("Your file was successfully uploaded!", { id: toastId });
    },
  });

  return { ...mutation, progress, stage };
};

export const useCreateDocument = () => {
  const toastId = "create-document";

  const router = useRouter();

  return useMutation({
    mutationFn: async ({
      document,
      imageId,
    }: {
      document: DocumentSchemaType;
      imageId: string;
    }) => {
      return createDocument({ document, imageId });
    },
    onMutate: () => {
      toast.loading("Creating your document...", { id: toastId });
    },
    onError: () => {
      toast.error("error creating your document", { id: toastId });
    },
    onSuccess: () => {
      toast.success("your document was successfully created!", { id: toastId });
      router.push("/dashboard/documents");
    },
  });
};

export const useUpdateDocument = () => {};
