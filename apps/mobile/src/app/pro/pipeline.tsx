import { PipelineScreen } from '@/components/pro/PipelineScreen';
import { professionalOnly } from '@/components/pro/professionalOnly';
import { pipelineOn } from '@/lib/pro-pipeline';

/** HZ-10 SCR-66: the professional's leads pipeline (pushed from Home). */
export default professionalOnly('Leads', pipelineOn, PipelineScreen);
