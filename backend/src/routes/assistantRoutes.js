import { Router } from 'express'
import { getAssistantConversation, postAssistantMessage, startNewAssistantConversation } from '../controllers/assistantChatController.js'
import { protectSelf } from '../middlewares/authMiddleware.js'

const router = Router()

// protectSelf (no protect): preguntarle a Scooby solo guarda la conversación de la propia persona, así que
// también se permite a los lectores. Los datos de la finca que Scooby consulta siguen siendo solo de lectura.

router.get('/conversation', protectSelf, getAssistantConversation)
router.post('/conversation/new', protectSelf, startNewAssistantConversation)
router.post('/conversation/:id/message', protectSelf, postAssistantMessage)

export default router