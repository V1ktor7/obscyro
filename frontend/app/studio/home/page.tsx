import { redirect } from "next/navigation";

/** Home became the first page of Data. Its address still leads there. */
export default function HomePage() {
  redirect("/studio/data");
}
