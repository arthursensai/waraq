"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDeleteAccount } from "../profileHook";

const CONFIRM_WORD = "DELETE";

const DeleteAccountButton = () => {
  const { mutate, isPending } = useDeleteAccount();
  const [value, setValue] = useState("");

  return (
    <AlertDialog onOpenChange={(open) => !open && setValue("")}>
      <AlertDialogTrigger
        className={buttonVariants({ variant: "outline" })}
        disabled={isPending}
      >
        Delete account
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete your account?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes your profile, documents, notes and AI chat
            history. This cannot be undone. Type{" "}
            <span className="font-semibold">{CONFIRM_WORD}</span> to confirm.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Input
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
          placeholder={CONFIRM_WORD}
          autoComplete="off"
        />
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            disabled={value !== CONFIRM_WORD || isPending}
            onClick={() => mutate()}
          >
            Delete forever
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteAccountButton;
