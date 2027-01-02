/**
 * When the tests play. The page's clock starts at a fixed moment and then runs on as usual; the local API takes its
 * time from the page (e2e/server/api.py). Times are those of the phone, in Los Angeles.
 */

/** A plain Tuesday: no holiday, and no change to or from summer time near it. */
export const TUESDAY = '2027-03-09';
export const WEDNESDAY = '2027-03-10';

/** `at(TUESDAY, '11:30')`. Good for dates in winter time only, before 14 March 2027. */
export const at = (date: string, time: string) => new Date(`${date}T${time}:00-08:00`);

/** Half an hour before lunch: today's pick is open and can still be changed. */
export const BEFORE_LUNCH = at(TUESDAY, '11:30');
