import type { InterviewType } from "../../api/interview";
import type { Profile } from "../../api/student";
import type { Page } from "../pageList";
import type { Coaching } from "../useCoaching";
import type { StudentRecords } from "../useStudentRecords";

export type PageProps = {
  token: string;
  profile: Profile;
  records: StudentRecords;
  coaching: Coaching;
  roleName: string;
  onOpen: (page: Page | "history") => void;
  onPractise: (skillId?: string, type?: InterviewType) => void;
};
