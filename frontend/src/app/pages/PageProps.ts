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
  /** The company opened last, so it is still there after an interview. */
  company: string;
  onCompany: (name: string) => void;
  onPractise: (
    skillId?: string,
    type?: InterviewType,
    questions?: string[],
  ) => void;
};
