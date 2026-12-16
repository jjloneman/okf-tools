/*
 * Where a person asks for a sign-off, the sign-off comment on a pull request
 * or the dashboard, as the refusals name it, so both go through the same
 * checks and each says where to look.
 */

/** Where the records asked for are listed. */
export type SignOffPlace = "comment" | "dashboard";

/** How the refusals name one place. */
type PlaceWords = {
  /** When a record is listed again, as a clause. @example "once it has run" */
  again: string;

  /**
   * When a record whose cited file changed is listed again.
   *
   * @example "once the dashboard has updated"
   */
  againAtHead: string;

  /** The place, after "isn't marked". @example "on the dashboard" */
  inPlace: string;

  /** The place by name. @example "the dashboard" */
  name: string;

  /** What a record must carry there. @example "a box" */
  unlisted: string;
};

/** How the refusals name each place. */
export const PLACE_WORDS: Readonly<Record<SignOffPlace, PlaceWords>> = {
  comment: {
    again: "once the OKF check on the latest commit has run",
    againAtHead: "once the OKF check has run, which lists it again at the head",
    inPlace: "in the sign-off comment",
    name: "the sign-off comment",
    unlisted:
      'isn\'t marked "not verified" or "verify again" in the sign-off comment',
  },
  dashboard: {
    again: "once the dashboard has updated",
    againAtHead: "once the dashboard has updated",
    inPlace: "on the dashboard",
    name: "the dashboard",
    unlisted: "has no box you checked on the dashboard",
  },
};
