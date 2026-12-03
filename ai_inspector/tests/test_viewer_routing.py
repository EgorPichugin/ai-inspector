"""Exercise the existing chat, workspace and durable tool path with offline model decisions."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from uuid import uuid4

from ai_inspector.agent import ChatMessageRequest, CreateChatRequest
from ai_inspector.config import Settings
from ai_inspector.errors import APIError
from ai_inspector.service import InspectorService, Principal
from ai_inspector.workspace import PROJECT_PLAN_ID


def tool(name, args=None):
    return {"role": "assistant", "tool_calls": [{"id": "test-call", "type": "function",
            "function": {"name": name, "arguments": json.dumps(args or {})}}]}


class ViewerRoutingTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        settings = Settings(Path(directory.name), 'test-operator', 'test-device')
        self.service = InspectorService(settings)
        self.operator = Principal('operator', settings.project_id)
        self.agent = self.service.agent
        self.agent.chat_router = Mock()
        self.agent.model = Mock(spec=['complete'])
        chat, _ = self.agent.create_chat(self.operator, CreateChatRequest(
            schema_version='0.1', request_id=uuid4(), room_id='B01'))
        self.chat_id = chat['chat_id']

    def upload(self, name):
        file_id = str(uuid4())
        self.service.workspace.upload(self.operator, self.chat_id, file_id, name, io.BytesIO(name.encode()))
        return file_id

    def request(self, text, view, files=()):
        self.agent.chat_router.complete.return_value = tool("ifc_view", view)
        return ChatMessageRequest(schema_version='0.1', request_id=uuid4(), text=text, file_ids=list(files))

    def submit(self, request):
        return self.agent.submit(self.operator, self.chat_id, request)[0]

    def test_room_command_uses_selected_file_and_replays_without_model(self):
        self.upload('old.ifc')
        selected = self.upload('new.ifc')
        request = self.request('Show B01 in 3D', {'mode': 'room_3d', 'room_id': 'B01'}, [selected])
        run = self.submit(request)
        self.assertEqual(run['status'], 'completed', run)
        tool, = run['tool_results']
        viewer = tool['result']['viewer']
        self.assertEqual((viewer['mode'], viewer['room_id'], viewer['file_id']), ('room_3d', 'B01', selected))
        self.assertEqual(self.submit(request)['run_id'], run['run_id'])
        self.agent.chat_router.complete.assert_called_once()
        self.agent.model.complete.assert_not_called()

    def test_3d_floor_uses_ifc_even_when_published_drawing_exists(self):
        model = self.upload('house.ifc')
        run = self.submit(self.request('Show me 3D model of the first floor', {'mode':'storey_3d','storey':1}))
        view = run['tool_results'][0]['result']['viewer']
        self.assertEqual((view['mode'], view['file_id'], view['storey']), ('storey_3d', model, 1))
        self.assertNotIn('drawing', view)

    def test_first_floor_uses_published_sheet_in_new_chat(self):
        run = self.submit(self.request('Show the first floor plan', {'mode': 'floor_plan', 'storey': 1}))
        self.assertEqual(run['status'], 'completed', run)
        tool, = run['tool_results']
        self.assertEqual(tool['result']['viewer']['file_id'], PROJECT_PLAN_ID)
        self.agent.chat_router.complete.assert_called_once()
        self.agent.model.complete.assert_not_called()

    def test_named_project_sheet_is_delivered_in_chat(self):
        drawing = self.upload('A-201 Window Detail.pdf')
        result = self.submit(self.request('Show drawing A-201', {'mode':'drawing','drawing_name':'A-201'}))
        self.assertEqual(result['status'], 'completed', result)
        self.assertEqual(result['tool_results'][0]['result']['viewer']['file_id'], drawing)
        self.assertIn('in chat', result['reply'])

    def test_published_floor_plan_is_available_without_selecting_an_ifc(self):
        drawing = self.upload('A-101 First Floor Plan.pdf')
        self.upload('A-101 First Floor Plan.png')
        result = self.submit(self.request('Show first floor plan', {'mode':'floor_plan','storey':1}))
        self.assertEqual(result['tool_results'][0]['result']['viewer']['file_id'], drawing)

    def test_interrupted_view_resumes_the_pinned_command_after_restart(self):
        selected = self.upload('original.ifc')
        request = self.request('Show B01 in 3D', {'mode': 'room_3d', 'room_id': 'B01'}, [selected])
        with patch.object(self.agent, '_execute', side_effect=APIError(
                503, 'storage_unavailable', 'Temporary storage failure', retryable=True)):
            interrupted = self.submit(request)
        self.assertEqual(interrupted['status'], 'retryable', interrupted)
        self.assertFalse(interrupted['tool_results'])
        self.agent.chat_router.complete.assert_called_once()

        restarted = InspectorService(self.agent.settings, model_client=Mock(spec=['complete']))
        self.upload('other.ifc')
        run, status_code = restarted.agent.submit(self.operator, self.chat_id, request)
        self.assertEqual(status_code, 200)
        self.assertEqual(run['run_id'], interrupted['run_id'])
        self.assertEqual(run['status'], 'completed', run)
        tool, = run['tool_results']
        self.assertEqual(tool['result']['viewer']['file_id'], selected)
        restarted.agent.model.complete.assert_not_called()

    def test_room_with_ambiguous_files_does_not_dispatch(self):
        self.upload('a.ifc')
        self.upload('b.ifc')
        run = self.submit(self.request('Show B02 in 3D', {'mode': 'room_3d', 'room_id': 'B02'}))
        self.assertEqual(run['error']['code'], 'ifc_selection_required', run)
        self.assertFalse(run['tool_results'])
        self.agent.model.complete.assert_not_called()

    def test_domain_handoff_checks_scope_before_work(self):
        text = "Inspect the window"
        self.agent.chat_router.complete.return_value = tool("inspect_project")
        self.agent.model.complete.side_effect = [
            {"role": "assistant", "content": json.dumps({"status": "in_scope", "intent": "inspection",
                                                       "product_request": text, "language": "en"})},
            {"role": "assistant", "content": "Which window?"},
            {"role": "assistant", "content": '{"verdict":"approved"}'},
        ]
        run = self.submit(ChatMessageRequest(schema_version='0.1', request_id=uuid4(), text=text))
        self.assertEqual(run['reply'], 'Which window?', run)
        self.assertEqual(self.agent.model.complete.call_count, 3)
        self.assertIn('AI_INSPECTOR_SCOPE', self.agent.model.complete.call_args_list[0].args[0][0]['content'])

    def test_model_text_passes_through_without_tools(self):
        for text, reply in [('are you online?', 'Yes, what are we inspecting?'),
                            ('привези пиццу', 'Я помогаю с вопросами по объекту.')]:
            self.agent.chat_router.complete.reset_mock()
            self.agent.chat_router.complete.return_value = {'role': 'assistant', 'content': reply}
            run = self.submit(ChatMessageRequest(schema_version='0.1', request_id=uuid4(), text=text))
            self.assertEqual(run['reply'], reply, run)
            self.assertFalse(run['tool_results'])
            self.agent.chat_router.complete.assert_called_once()
            self.agent.model.complete.assert_not_called()

    def test_status_uses_the_tool_then_ember_reads_its_result(self):
        for name, text in [('device_status', 'Is the robot online?'), ('session_get', 'Is the session active?')]:
            self.agent.chat_router.complete.side_effect = [tool(name), {'role': 'assistant', 'content': 'Status received.'}]
            run = self.submit(ChatMessageRequest(schema_version='0.1', request_id=uuid4(), text=text))
            self.assertEqual(run['reply'], 'Status received.', run)
            result, = run['tool_results']
            self.assertEqual(result['name'], name)
            messages, tools, _ = self.agent.chat_router.complete.call_args.args
            self.assertEqual(json.loads(messages[-1]['content'])['result'], result['result'])
            self.assertEqual(tools, [])
            self.agent.model.complete.assert_not_called()
