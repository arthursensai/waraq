import type { Metadata } from "next";
import ProfileForm from "@/src/features/profile/components/profileForm";

export const metadata: Metadata = {
  title: "Your Profile | Waraq",
};

const Page = () => {
  return (
    <section className="flex w-full flex-1 flex-col gap-6 py-6">
      <div className="w-full max-w-md mx-auto flex flex-col gap-1">
        <h1 className="text-lg font-semibold">Your Profile</h1>
        <p className="text-sm text-muted-foreground">
          Here where you can manage your profile.
        </p>
      </div>

      <ProfileForm />
    </section>
  );
};

export default Page;
