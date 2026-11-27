"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  deleteAccount,
  fetchProfile,
  handleOnBoarding,
  updateImage,
  updateProfile,
} from "./profileAPI";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

export const useOnBoarding = () => {
  const toastId = "user-boarding";
  const router = useRouter();
  return useMutation({
    mutationFn: async ({
      username,
      imageFile,
    }: {
      username: string;
      imageFile: File;
    }) => {
      return await handleOnBoarding({ username, imageFile });
    },
    onMutate: () => {
      toast.loading("Creating your profile...", { id: toastId });
    },
    onError: () => {
      toast.error("Error creating your profile", { id: toastId });
    },
    onSuccess: () => {
      toast.success("Welcome to Waraq!", { id: toastId });
      router.push("/dashboard");
    },
  });
};

export const useFetchProfile = () => {
  return useQuery({
    queryKey: ["profile"],
    queryFn: fetchProfile,
  });
};

export const useUpdateProfile = () => {
  const queryClient = useQueryClient();

  const toastId = "update-profile";

  return useMutation({
    mutationFn: async ({
      profileId,
      username,
      imageFile,
      imageId,
    }: {
      profileId: string;
      username: string;
      imageId: string | null;
      imageFile?: File;
    }) => {
      await Promise.all([
        imageFile ? updateImage(imageFile, profileId, imageId) : null,
        updateProfile({ username, profile_id: profileId }),
      ]);
    },

    onMutate: () => {
      toast.loading("Updating your profile...", { id: toastId });
    },

    onError: () => {
      toast.error("Error updating your profile", { id: toastId });
    },

    onSuccess: () => {
      toast.success("Your profile was successfully updated", { id: toastId });

      queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
  });
};

export const useDeleteAccount = () => {
  const toastId = "delete-account";
  const router = useRouter();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteAccount,
    onMutate: () => {
      toast.loading("Deleting your account...", { id: toastId });
    },
    onError: (error: Error) => {
      toast.error(error.message, { id: toastId });
    },
    onSuccess: () => {
      toast.success("Your account was deleted", { id: toastId });
      queryClient.clear();
      router.push("/");
    },
  });
};
