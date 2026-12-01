import { internalServerError, success } from '@app/api/utils/response';
import { withStaff } from '@app/api/utils/withStaff';

import { createClient } from '@helpers/prisma/server';

import { syncAllScholarships } from '../applying';

/** Applies every scholarship to the family rows of the months it covers. */
const applyAll = async () => {
	try {
		return success(await syncAllScholarships(createClient()));
	} catch (error) {
		console.log('Apply scholarships error', error);

		return internalServerError();
	}
};

export const POST = withStaff(applyAll);
