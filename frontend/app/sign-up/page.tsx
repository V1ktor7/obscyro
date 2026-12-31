import { redirect } from "next/navigation";

// There is no public sign-up: accounts are created from the Studio's Home by
// whoever may. An old link to /sign-up leads to the sign-in gate.
export default function SignUpPage() {
  redirect("/sign-in");
}
