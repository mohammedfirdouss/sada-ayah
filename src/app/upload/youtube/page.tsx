import { redirect } from "next/navigation";

/** The YouTube form now lives on /upload beside the file upload; old links still land there. */
export default function YouTubeUploadPage(): never {
  redirect("/upload?from=youtube");
}
