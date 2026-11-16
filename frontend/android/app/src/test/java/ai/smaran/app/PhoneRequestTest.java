package ai.smaran.app;
import org.junit.Test;
import static org.junit.Assert.*;
public class PhoneRequestTest {
 @Test public void approvalMustBeUnambiguous() {
   assertTrue(PhoneRequest.yes("haan")); assertTrue(PhoneRequest.yes("yes please"));
   assertFalse(PhoneRequest.yes("yes but do not send")); assertFalse(PhoneRequest.yes("not yes"));
   assertTrue(PhoneRequest.no("mat karo"));
 }
 @Test public void screenQuestionIsNotAnAssertionOfAccess() {
   assertEquals("screen",PhoneRequest.parse("hey smaran can you see my screen").action);
 }
 @Test public void draftIsLiteralAndDoesNotSend() {
   PhoneRequest req=PhoneRequest.parse("type \"hello, send me a photo\"");
   assertEquals("type",req.action); assertEquals("hello, send me a photo",req.value);
   assertEquals("send",PhoneRequest.parse("send this message").action);
 }
 @Test public void exactVisibleNameAndRiskyLabels() {
   assertEquals("Ravi",PhoneRequest.parse("tap Ravi").value);
   assertNull(PhoneRequest.parse("tap this person"));
   assertTrue(PhoneRequest.blockedLabel("Send")); assertTrue(PhoneRequest.blockedLabel("Pay now"));
   assertFalse(PhoneRequest.blockedLabel("Ravi"));
 }
 // Coding and writing requests are questions for the AI, not screen actions:
 // they used to vanish into "I cannot see another app" (2026-11-17).
 @Test public void writingRequestsAreNotScreenCommands() {
   assertNull(PhoneRequest.parse("Write a Python function to reverse a string"));
   assertNull(PhoneRequest.parse("Write an email to my manager asking for leave"));
   assertNull(PhoneRequest.parse("type a story about a dragon"));
   assertNull(PhoneRequest.parse("click on the link and summarise it"));
 }
 @Test public void quotedOrShortCommandsStillWork() {
   assertEquals("type", PhoneRequest.parse("write \"hello there\"").action);
   assertEquals("type", PhoneRequest.parse("type hello there").action);
   assertEquals("tap", PhoneRequest.parse("tap Settings").action);
 }
}