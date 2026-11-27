import { createClient } from "@/lib/supabase/client";
import { uploadFiles } from "@/lib/uploadThing/image-router";

export const uploadProfileImage = async ({
  imageFile,
  ownerId,
}: {
  imageFile: File;
  ownerId: string;
}) => {
  const supabase = createClient();

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error("No user session found");

  const res = await uploadFiles("imageUploader", {
    files: [imageFile],
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res[0]) throw new Error("Upload failed");

  const fileData = res[0];

  const { data, error } = await supabase
    .from("images")
    .insert({
      key: fileData.key,
      url: fileData.ufsUrl,
      owner_id: ownerId,
      owner_type: "profile",
    })
    .select()
    .single();

  if (error) throw new Error("Error adding profile image");

  return data;
};

export const handleOnBoarding = async ({
  username,
  imageFile,
}: {
  username: string;
  imageFile: File;
}) => {
  const supabase = createClient();

  const user_id = (await supabase.auth.getUser()).data.user?.id;

  if (!user_id) throw new Error("No user session found");

  const { data, error } = await supabase
    .from("profiles")
    .upsert({ user_id, username }, { onConflict: "user_id" })
    .select()
    .single();

  if (error) throw new Error("Error creating profile");

  await uploadProfileImage({ imageFile, ownerId: data.id });

  return data;
};

export const fetchProfile = async () => {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("profile_with_image")
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error("error getting user's profile");
  }

  return data;
};

export const updateImage = async (
  imageFile: File,
  profileId: string,
  imageId?: string | null,
) => {
  const supabase = createClient();

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error("No user session found");

  const res = await uploadFiles("imageUploader", {
    files: [imageFile],
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res[0]) throw new Error("Upload failed");

  const fileData = res[0];

  if (imageId) {
    await supabase
      .from("images")
      .update({
        owner_id: null,
        owner_type: null,
        nulled_at: new Date().toISOString(),
      })
      .eq("id", imageId);
  }

  const { data, error } = await supabase
    .from("images")
    .insert({
      key: fileData.key,
      url: fileData.ufsUrl,
      owner_id: profileId,
      owner_type: "profile",
    })
    .select()
    .single();

  if (error) throw new Error("Error updating user's profile");

  return data;
};

export const updateProfile = async ({
  username,
  profile_id,
}: {
  username: string;
  profile_id: string;
}) => {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("profiles")
    .update({ username })
    .eq("id", profile_id);

  if (error) {
    throw new Error("error updating user's profile");
  }

  return data;
};

export const deleteAccount = async () => {
  const res = await fetch("/api/account", { method: "DELETE" });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? "Error deleting your account");
  }

  // The auth user no longer exists; clear the local session. Ignore errors
  // because the server-side session is already gone.
  const supabase = createClient();
  await supabase.auth.signOut().catch(() => null);

  return true;
};
