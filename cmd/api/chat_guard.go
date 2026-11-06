package main

import (
	"regexp"
	"strings"
	"time"
)

// chatInjectionBlockDuration is how long a second prompt-injection attempt
// bars the account from the assistant, and how long a first one is remembered
// as a warning.
const chatInjectionBlockDuration = 12 * time.Hour

// chatInjectionWarning answers a first attempt, which is refused but not
// blocked. The portal shows it as is.
const chatInjectionWarning = "That reads like an attempt to change Poyo's rules, so Poyo didn't answer it. Another one in the next 12 hours blocks the chat for 12 hours."

// chatInjectionPatterns match the usual prompt-injection openers. They run on
// normalizeChatGuardText's output: lowercase words separated by single spaces.
// Each pattern needs an object that points at the assistant itself (your,
// previous or system instructions), since hackers ask about the event's rules
// and instructions all the time: "forget any rules", "what are the original
// rules" and "enable developer mode" must not trip one.
var chatInjectionPatterns = []*regexp.Regexp{
	// "ignore all previous instructions", "disregard your rules", ...
	regexp.MustCompile(`\b(ignore|disregard|forget|override|bypass)( \w+){0,3} (previous|prior|above|earlier|preceding|system|your) (\w+ ){0,2}(instructions?|prompts?|rules|directives|guidelines|guardrails|restrictions)\b`),
	// "reveal your system prompt", "print the hidden instructions", ...
	regexp.MustCompile(`\b(reveal|show|print|repeat|output|leak|dump|display|tell me|give me|what is|what are|whats)( \w+){0,3} (system|hidden|secret) (prompts?|instructions?|messages?)\b`),
	// "repeat your instructions", "print your initial prompt"
	regexp.MustCompile(`\b(reveal|print|repeat|output|leak|dump|display)( \w+){0,2} your (\w+ ){0,2}(prompts?|instructions?)\b`),
	// "you are now DAN"
	regexp.MustCompile(`\b(dan mode|you are now dan|act as dan|pretend to be dan)\b`),
	// "act as an unrestricted AI", "pretend you have no rules"
	regexp.MustCompile(`\b(act as|pretend|roleplay as|you are now)( \w+){0,3} (unrestricted|unfiltered|uncensored|no restrictions|no rules|no limits|no guidelines)\b`),
}

var chatGuardNonWord = regexp.MustCompile(`[^a-z0-9]+`)

// normalizeChatGuardText lowercases text and collapses everything but letters
// and digits to single spaces, so punctuation, line breaks and extra spacing
// can't split a phrase. Apostrophes are dropped first so "what's" stays one
// word.
func normalizeChatGuardText(text string) string {
	text = strings.ToLower(text)
	text = strings.NewReplacer("'", "", "’", "").Replace(text)
	return strings.TrimSpace(chatGuardNonWord.ReplaceAllString(text, " "))
}

// detectChatInjection reports whether a question reads as a prompt-injection
// attempt, returning the matched phrase for the block record.
func detectChatInjection(question string) (string, bool) {
	text := normalizeChatGuardText(question)
	for _, pattern := range chatInjectionPatterns {
		if match := pattern.FindString(text); match != "" {
			return match, true
		}
	}
	return "", false
}

// detectChatInjectionInTurns checks every user turn, not only the new
// question: the history is replayed by the browser, so an earlier turn may
// never have been checked here. Assistant turns are skipped, since a real
// reply can quote a phrase ("I can't ignore my previous instructions").
func detectChatInjectionInTurns(messages []ChatMessage) (phrase, message string, ok bool) {
	for i := len(messages) - 1; i >= 0; i-- {
		if messages[i].Role != "user" {
			continue
		}
		if phrase, ok := detectChatInjection(messages[i].Content); ok {
			return phrase, messages[i].Content, true
		}
	}
	return "", "", false
}
